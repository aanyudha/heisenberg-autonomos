"""One supervised, local request. Only the parent selects private roots."""
import os
import sys
import time
import json
import hashlib
import re
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
LOCK=threading.Lock()


def emit(**message):
    with LOCK:
        print(json.dumps(dict(id=REQ['id'],**message),allow_nan=False,separators=(',',':')),flush=True)


def heartbeat():
    while not DONE.wait(2):
        emit(beat=True)


def read(path,limit=12000000):
    if not path.is_file() or path.is_symlink():
        raise ValueError('DATA_UNAVAILABLE')
    if path.stat().st_size>limit:
        raise ValueError('SIZE_LIMIT')
    return json.loads(path.read_text('utf-8-sig'))


def save(path,obj):
    blob=json.dumps(obj,allow_nan=False,separators=(',',':')).encode()
    if len(blob)>12000000:
        raise ValueError('SIZE_LIMIT')
    tmp=path.with_suffix('.'+REQ['id']+'.tmp')
    with tmp.open('xb') as f:
        f.write(blob)
    os.replace(tmp,path)
    return hashlib.sha256(blob).hexdigest()


def load_model(ref):
    if not re.fullmatch('[a-f0-9-]{36}',ref['id']):
        raise ValueError('MODEL_ID')
    path=MODELS/(ref['id']+'.json')
    if not path.is_file() or path.is_symlink() or path.stat().st_size>4000000:
        raise ValueError('MODEL_INTEGRITY')
    blob=path.read_bytes()
    if hashlib.sha256(blob).hexdigest()!=ref['hash']:
        raise ValueError('MODEL_INTEGRITY')
    obj=json.loads(blob)
    if (obj['source']!=SOURCE or obj['workspace']!=REQ['workspace'] or obj['schema']!=1
        or obj['versions']!=m.VERSIONS or obj['lineage']!=ref['data'] or obj['params']!=m.PARAM):
        raise ValueError('MODEL_INCOMPATIBLE')
    return obj


def contract(value):
    import mermaid as m
    import numpy as np
    if value is None:
        return None
    if (set(value)!=set(m.SPEC) or any(type(v) not in (int,float) or not 0<=v<=1e6 for v in value.values())
        or min(value[k] for k in ('lot','step','minimum','tick','tickValue'))<=0
        or not value['minimum']<=value['lot']<=value['maximum']
        or not np.isclose(value['lot']/value['step'],round(value['lot']/value['step']))):
        raise ValueError('INVALID_CONTRACT')
    return value


# Stored bars are bounded per frame so the merged dataset stays inside the
# worker JSON limits and below m.check's 60000 row guard.
HARD_CAPS = dict(D1=500, H4=1250, H1=4900, M30=8000, M15=16000, M5=59000)


def history_rows(with_offset=False, audit=None):
    """Read-only view of the owner's acquired bars keyed by frame."""
    path = DATA / 'history.db'
    if not path.is_file() or path.is_symlink():
        return ({}, None) if with_offset else {}
    import sqlite3
    uri = path.resolve().as_uri() + '?mode=ro'
    con = sqlite3.connect(uri, uri=True, timeout=5)
    try:
        con.execute('BEGIN')
        if any(k not in HARD_CAPS for k, in con.execute("SELECT DISTINCT tf FROM bars")):
            raise ValueError('INVALID_ROWS')
        offset = None
        if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='projection'").fetchone():
            meta = con.execute("SELECT offsetMs FROM projection WHERE id=1").fetchone()
            if meta:
                offset = meta[0]
                if type(offset) is not int or offset % 900000 or not -43200000 <= offset <= 50400000:
                    raise ValueError('INVALID_ROWS')
        if audit is not None:
            audit['inventory']=con.execute("SELECT count(*) FROM bars WHERE tf='H1'").fetchone()[0]
        rows = []
        for frame, cap in HARD_CAPS.items():
            rows.extend(reversed(con.execute(
                'SELECT tf,raw,o,h,l,c FROM bars WHERE tf=? ORDER BY raw DESC LIMIT ?',
                (frame, cap)).fetchall()))
    finally:
        con.close()
    out = {}
    for tf, raw, o, h, l, c in rows:
        if tf not in HARD_CAPS or type(raw) is not int \
                or any(type(v) not in (int, float) for v in (o, h, l, c)):
            raise ValueError('INVALID_ROWS')
        out.setdefault(tf, []).append([raw, o, h, l, c])
    return (out, offset) if with_offset else out


def merge_history(prior, hist, projection=None):
    """Project acquired history onto the observed UTC axis and merge it in.

    One offset from the newest observed bar keeps every frame aligned.
    Observed rows win on raw duplicates and on equal projected times, and
    only history rows are ever dropped, so observed-only data is unchanged.
    """
    if not hist:
        return prior
    newest = None
    for rows in prior.values():
        for r in rows:
            if newest is None or r[0] > newest[0]:
                newest = r
    offset = projection if projection is not None else ((newest[5] - newest[0]) if newest else 0)
    merged = {}
    for tf in set(prior) | set(hist):
        obs = prior.get(tf, [])
        ms = m.PERIOD[tf]
        cap = max(HARD_CAPS[tf], len(obs))
        seen = {r[5] for r in obs}
        cand = [(r[0], 0, r) for r in obs]
        for raw, o, h, l, c in hist.get(tf, []):
            if raw not in seen:
                at = raw - offset
                cand.append((at, 1, [at, o, h, l, c, raw]))
        cand.sort(key=lambda x: (x[0], x[1]))
        out = []
        for at, prio, row in cand:
            if out and at - out[-1][0] < ms:
                if prio:
                    # A history bar that breaks the frame grid or a DST seam.
                    continue
                # Observed evidence is never dropped to make room for history.
                while out and out[-1][1] and at - out[-1][0] < ms:
                    out.pop()
            out.append((at, prio, row))
        drop = max(0, len(out) - cap)
        if drop:
            kept = []
            for at, prio, row in out:
                if drop and not prio:
                    kept.append((at, prio, row))
                elif drop:
                    drop -= 1
                else:
                    kept.append((at, prio, row))
            out = kept
        merged[tf] = [r for _, _, r in out]
    return merged


def reasons(b, valid, usable=None):
    """Partition every rejected decision slot: warmup, gap, frames, then path.

    path counts valid decisions whose six-bar trade has not closed yet or
    crosses a session gap, so the simulated outcome (the label) is unknown."""
    warm = np.arange(len(b) - 1) < 199
    gap = np.diff(b[:, 0]) != m.HOUR
    out = dict(warmup=int(warm.sum()),
               gap=int((~warm & gap).sum()),
               frames=int((~warm & ~gap & ~valid[:-1]).sum()))
    if usable is not None:
        out['path'] = int((~warm & ~gap & valid[:-1]).sum()) - usable
    return out


def inputs(audit=None):
    if SOURCE=='synthetic':
        return m.simulation(REQ['cursor']),m.SPEC,'synthetic UTC',None
    if SOURCE=='import':
        obj=read(ROOT/'imports'/'mermaid.json')
        if (not isinstance(obj,dict) or set(obj)-{'symbol','basis','clock','frames','spec','closed'}
            or obj.get('symbol')!='EURUSD' or obj.get('basis')!='bid' or obj.get('clock')!='UTC'
            or obj.get('closed') is not True):
            raise ValueError('IMPORT_SCHEMA')
        return obj['frames'],contract(obj.get('spec')),'owner UTC declaration',None
    if SOURCE=='archive':
        # Use actual archived observer exports with normalized and native evidence.
        directory=ROOT/'reports'/'mt5-observer'
        path=directory/'observation.json'
        if not path.is_file():
            raise ValueError('ARCHIVE_CLOCK_REQUIRED')
        q=read(path)['q']
        ins=q['inspection']
        clock=ins['clock']
        if (ins['symbol']!='EURUSD' or not ins['identity'] or ins['classification']!='demo'
            or clock['status']!='CURRENT' or clock['rawAt']-clock['offsetSeconds']*1000!=q['at']
            or clock['checkedAt']-q['at']!=clock['tickAgeMs'] or not -1000<=clock['tickAgeMs']<=10000):
            raise ValueError('ARCHIVE_CLOCK_REQUIRED')
        for k,rows in q['frames'].items():
            if ([r[0]+clock['offsetSeconds']*1000 for r in rows]!=q['rawTimes'][k]
                or ins['charts'][k]['at']!=rows[-1][0] or rows[-1][0]+m.PERIOD[k]>q['at']):
                raise ValueError('ARCHIVE_CLOCK_REQUIRED')
        return q['frames'],None,'historical session projection',q['rawTimes']
    if SOURCE!='observed':
        raise ValueError('INVALID_SOURCE')
    path=DATA/'observed.json'
    prior=read(path) if path.exists() else {}
    if REQ.get('snapshot'):
        snap=REQ['snapshot']
        for key,rows in snap['frames'].items():
            # A raw broker opening seen in two sessions keeps its earliest projection.
            old=prior.get(key,[])
            stamps=snap['rawTimes'][key]
            if len(rows)!=len(stamps) or any(a>=b for a,b in zip(stamps,stamps[1:])):
                raise ValueError('INVALID_ROWS')
            existing={r[5]:r[1:5] for r in old}
            if any(stamp in existing and existing[stamp]!=r[1:] for r,stamp in zip(rows,stamps)):
                raise ValueError('CONFLICTING_CANDLE')
            last=old[-1][5] if old else 0
            delta=[[ *r,stamp] for r,stamp in zip(rows,snap['rawTimes'][key]) if stamp>last]
            merged=(old+delta)[-min(54000,max(600,4500*m.HOUR//m.PERIOD[key])):]
            m.check(np.asarray(merged,float)[:,:5],m.PERIOD[key])
            prior[key]=merged
    # Observed rows stay unmerged on disk; acquired bars join only in memory.
    hist,projection=history_rows(True,audit)
    for key,rows in prior.items():
        native=[r[5] for r in rows]
        if any(type(r[5]) is not int or (r[5]-r[0])%900000 or
               not -43200000<=r[5]-r[0]<=50400000 for r in rows) or any(
               a>=b for a,b in zip(native,native[1:])):
            raise ValueError('INVALID_ROWS')
        known={r[5]:r[1:5] for r in rows}
        if any(r[0] in known and known[r[0]]!=r[1:] for r in hist.get(key,[])):
            raise ValueError('CONFLICTING_CANDLE')
    if hist and projection is None and not any(prior.values()):
        raise ValueError('ARCHIVE_CLOCK_REQUIRED')
    merged=merge_history(prior,hist,projection)
    if audit is not None:
        native={r[5] for r in prior.get('H1',[])}
        acquired={r[0] for r in hist.get('H1',[])}
        audit.update(cap=HARD_CAPS['H1'], duplicates=len(native & acquired),
                     omitted=len(native | acquired)-len(merged.get('H1',[])),
                     read=len(acquired), offsetMs=projection)
    if REQ.get('snapshot'):
        save(path,prior)
    pricing=observed_costs()
    if audit is not None:
        audit['pricing']=pricing
    return ({k:[r[:5] for r in rows] for k,rows in merged.items()},pricing.get('spec'),'terminal session projection',
            {k:[r[5] for r in rows] for k,rows in merged.items()})


def scenario_spec(broker, config, scenario):
    import costs
    symbol=REQ['symbol']
    spec=costs.normalize(broker,dict(version=1,symbol=symbol,**scenario['owner']),symbol)
    spec['scenario']=scenario['name'] if 'name' in scenario else config['scenario']
    schedule=config.get('schedule')
    if schedule and spec['scenario']!='gross':
        if (len(schedule)!=2 or any(type(n) is not int for n in schedule)
                or not 0<=schedule[0]<24 or not 1<=schedule[1]<=5):
            raise ValueError('COST_SCHEDULE')
        spec['schedule']=schedule
    return spec


def observed_costs():
    import costs
    broker=REQ.get('broker')
    config=REQ.get('configuration')
    if config is not None:
        info=dict(broker=broker,configuration=config)
        if config.get('reason'):
            return dict(**info,reason=config['reason'])
        try:
            return dict(**info,spec=scenario_spec(broker,config,config))
        except ValueError as exc:
            return dict(**info,reason=str(exc))
    path=DATA/'costs.json'
    try:
        owner=read(path,4096) if path.exists() else None
    except (ValueError,OSError,UnicodeError):
        return dict(broker=broker,reason='COST_FILE_INVALID')
    try:
        spec=costs.normalize(broker,owner,REQ.get('symbol','EURUSD'))
        return dict(broker=broker,spec=spec)
    except ValueError as exc:
        return dict(broker=broker,reason=str(exc))


def replay(model, pricing, model_hash):
    """Recreate holdout signals from immutable weights and original observed inputs."""
    identity=model['lineage']
    evidence=dict(version=1, data=identity, model=model_hash, pricing=pricing,
                  risk=REQ.get('risk'), rules=m.PARAM, libraries=m.VERSIONS)
    evaluation=dict(**evidence, exits=None, reason=pricing.get('reason'))

    def finish():
        evaluation['id']=m.digest([evidence,evaluation['reason']])
        return evaluation
    spec=pricing.get('spec')
    config=pricing.get('configuration',{})
    alternatives=config.get('alternatives',[])
    if not spec and not alternatives:
        return finish()
    reference=spec or scenario_spec(pricing['broker'],config,alternatives[0])
    if not re.fullmatch('[a-f0-9]{64}',identity):
        raise ValueError('DATASET_INTEGRITY')
    try:
        frozen=read(DATA/(identity+'.json'))
        raw,original=frozen['frames'],frozen['rawTimes']
        if identity!=m.digest([raw,None,'terminal session projection',original,REQ['workspace'],m.PARAM]):
            raise ValueError('DATASET_INTEGRITY')
    except (OSError,ValueError,KeyError,TypeError):
        evaluation['reason']='DATASET_INTEGRITY'
        return finish()
    frames={k:np.asarray(v,float) for k,v in raw.items()}
    b=frames['H1']
    from costs import aligned
    if not all(aligned(float(px),reference['tick']) for px in b[:,1:].flat):
        evaluation['reason']='PRICE_GRID'
        return finish()
    x,valid,names=m.join(frames)
    if names!=model['features'] or set(frames)!=set(m.PERIOD):
        evaluation['reason']='FEATURE_MISMATCH'
        return finish()
    _,_,_,t,idx=m.trade_targets(b,x,valid,m.SPEC)
    hold=idx[int(len(t)*.8):]
    actions=m.predict(model['weights'],x[hold],names)
    paths=[]
    if spec:
        evaluation['exits']=m.benchmark_b(b,hold,actions,spec,paths)
        if not evaluation['exits']:
            evaluation['reason']='NO_SIX_CLOSED_BARS'
            return finish()
        evaluation['paths']=paths
    comparisons={}
    for scenario in alternatives:
        alt=scenario_spec(pricing['broker'],config,scenario)
        totals=evaluation['exits'] if alt==spec else m.benchmark_b(b,hold,actions,alt)
        if totals:
            comparisons[scenario['name']]={k:v['hold'] for k,v in totals.items()}
    if comparisons:
        evaluation['scenarios']=comparisons
    return finish()


def run():
    op=REQ['op']
    ref=REQ.get('model')
    model=load_model(ref) if ref else None
    health=dict(python=m.VERSIONS['python'],libraries=m.VERSIONS,heartbeat=True,integrity=bool(model))
    if op=='doctor':
        return dict(health=health)
    audit={}
    raw,contract_spec,clock,original=inputs(audit)
    # An observed scenario belongs to B only. It cannot change legacy A
    # features, labels, data hashes, fold boundaries or model compatibility.
    spec=None if SOURCE=='observed' else contract_spec
    if not isinstance(raw,dict) or 'H1' not in raw or set(raw)-set(m.PERIOD):
        raise ValueError('MISSING_H1')
    if any(not isinstance(row,list) or len(row)!=5 or any(type(v) not in (float,int) for v in row)
           for rows in raw.values() for row in rows):
        raise ValueError('INVALID_ROWS')
    frames={k:np.asarray(rows,dtype=float) for k,rows in raw.items()}
    b=frames['H1']
    if len(b)>5000:
        raise ValueError('SIZE_LIMIT')
    joined=m.join(frames,spec['spread'] if spec else None)
    x,valid,names=joined
    missing_by_frame={}
    decision=b[:,0]+m.HOUR
    for key,period in m.PERIOD.items():
        if key not in frames:
            mask=np.ones(len(b),dtype=bool)
        else:
            closed=frames[key][:,0]+period
            ix=np.searchsorted(closed,decision,side='right')-1
            mask=(ix<59)|m.stale_frame(closed,ix,decision,period,b[:,0])
        missing_by_frame[key]=int(mask[199:-1].sum())
        if SOURCE=='observed':
            valid &= ~mask
    cost=sum(spec[k] for k in ('spread','commission','latency','slippage','swap')) if spec else m.COST
    label_spec=spec if spec else m.SPEC
    _,y,out,t,idx=m.trade_targets(b,x,valid,label_spec)
    gaps=np.diff(b[:,0])
    stamp=int(b[-1,0]+m.HOUR)
    fingerprint=m.digest([raw,spec,clock,original,REQ['workspace'],m.PARAM])
    evidence=[]
    for key,rows in frames.items():
        ms=m.PERIOD[key]
        j=int(np.searchsorted(rows[:,0]+ms,stamp,side='right'))-1
        if j<0:
            continue
        opened=int(rows[j,0])
        values=m.indicators(rows[:j+1])[-1].tolist()
        evidence.append(dict(frame=key, count=j+1, opened=opened, available=opened+ms,
                             raw=original[key][j] if original else opened,
                             usable=bool(j>=59 and not m.stale_frame(rows[:,0]+ms,j,stamp,ms,b[:,0])),
                             values=values))
    info=dict(source=SOURCE,hash=fingerprint,clock=clock,first=int(b[0,0]),last=stamp,
              indicators=evidence,
              rows=len(b),classified=len(b)-1,usable=len(y),matured=int((t>=REQ.get('since',0)).sum()),rejected=len(b)-1-len(y),cost=cost,contract=spec,
              classes=[int((y==k).sum()) for k in (-1,0,1)],missing=sorted(set(m.PERIOD)-set(frames)),
              gaps=int((gaps>m.HOUR).sum()),longGaps=int((gaps>=40*m.HOUR).sum()),
              reasons=reasons(b,valid,len(y)),label=m.LABEL,missingByFrame=missing_by_frame,flat=int((b[199:-1,2]==b[199:-1,3]).sum()),
              ready=bool(len(b)>=600 and len(y)>=350 and len(set(y.tolist()))>=2),
              latest=bool(valid[-1]),workspace=REQ['workspace'],basis='EURUSD H1 bid')
    audit.update(pending=1,missingSlots=int(np.maximum(0,np.floor(gaps/m.HOUR)-1).sum()),
                 irregular=int((gaps%m.HOUR!=0).sum()))
    if info['ready']:
        _,dev,hold=m.windows(t,m.PARAM['horizon'])
        audit.update(purged=len(t)-len(dev)-len(hold),holdout=len(hold),
                     unscored=len(dev)//5+len(dev)%5)
    if SOURCE=='observed':
        info['pricing']=audit.pop('pricing')
        info['contract']=contract_spec
    info['audit']=audit
    result=dict(health=health,info=info)
    if op in ('validate','train','compare'):
        target=DATA/(fingerprint+'.json')
        if not target.exists():
            save(target,dict(frames=raw,rawTimes=original,info=info))
    if op=='train':
        if REQ.get('previousHash')==fingerprint:
            raise ValueError('UNCHANGED_DATA')
        if not info['ready']:
            raise ValueError('INSUFFICIENT_DATA')
        report,weights=m.experiment(b,joined,cost,SOURCE,spec,lambda p:emit(progress=p))
        if 'M15.fast_atr' in names:
            # Every eligible decision is checked against the actual TypeScript gate.
            setup=x[idx]
            timing=setup[:,names.index('M15.fast_atr'):]
            signals=m.combine(dict(dummy=np.zeros(len(idx))),setup,names)['section53_alignment']
            result['alignment']=np.column_stack((m.direction(setup),setup[:,3],m.direction(timing),timing[:,3],signals)).tolist()
        artifact=dict(source=SOURCE,workspace=REQ['workspace'],schema=1,versions=m.VERSIONS,
                      lineage=fingerprint,features=names,weights=weights,params=m.PARAM,cost=cost,
                      center=x[idx[:max(1,int(len(idx)*.7))]].mean(0).tolist(),
                      std=x[idx[:max(1,int(len(idx)*.7))]].std(0).tolist(),until=stamp)
        model_id=REQ['id']
        sha=save(MODELS/(model_id+'.json'),artifact)
        report['data_sha256']=fingerprint
        if SOURCE=='observed':
            evaluation=replay(artifact,info['pricing'],sha)
            result['evaluation']=evaluation
            report.update(contract=contract_spec,exits=evaluation['exits'],
                          evaluationId=evaluation['id'],exitReason=evaluation['reason'])
        if not report.get('exits'):
            # A is scored with the default contract. Measured costs (B) were not applied.
            report['warnings']=['EXITS_NOT_EVALUATED']
        save(DATA/(model_id+'.report.json'),report)
        result.update(report=report,hash=sha)
    if op in ('compare','evaluate','predict','collect') and model:
        if op=='collect' and stamp-model['until']>30*24*m.HOUR:
            result['blocker']='STALE_MODEL'
            model=None
    if op in ('compare','evaluate','predict','collect') and model:
        if names!=model['features'] or cost!=model['cost']:
            raise ValueError('FEATURE_MISMATCH')
        if op in ('compare','evaluate'):
            # Only observations after the frozen training/evaluation dataset are forward evidence.
            ok=t>=model['until']
            champion=REQ.get('champion')
            active=load_model(champion) if champion else None
            if active:
                if active['features']!=names or active['cost']!=cost:
                    raise ValueError('FEATURE_MISMATCH')
                ok &= t>=active['until']
            result['forward']={'n':int(ok.sum())}
            if ok.any():
                for name,obj in [('candidate',model),('champion',active)]:
                    if obj:
                        v=m.predict(obj['weights'],x[idx[ok]],names)['majority']
                        result['forward'][name]=m.trade_metrics(v,out,np.flatnonzero(ok))
        if op in ('collect','predict') and valid[-1] and stamp>=model['until']:
            votes=m.predict(model['weights'],x[[-1]],names)
            action=int(votes['majority'][0])
            direction=int(m.direction(x[[-1]])[0])
            z=np.divide(x[-1]-model['center'],model['std'],out=np.zeros(len(names)),where=np.array(model['std'])>1e-9)
            result['prediction']=dict(at=stamp,action=action,trend=direction,rsi=float(x[-1,3]),
                votes=[int(votes[k][0]) for k in ('logistic','forest','boosting')],
                cost=cost,drift=bool(np.mean(np.abs(z)>3)>.2),label=m.LABEL,
                next=stamp+m.PARAM['horizon']*m.HOUR)
    if SOURCE=='observed' and op=='compare' and model:
        result['evaluation']=replay(model,info['pricing'],ref['hash'])
    if op in ('collect','predict','evaluate'):
        # Matured labels only. The parent links them to saved forecasts by target opening.
        wanted=set(REQ.get('pending',[]))
        # [opening, H1 move] for legacy decisions, plus the net pips of the
        # simulated SELL and BUY once the six-bar trade has closed.
        result['outcomes']=[]
        atr=m.indicators(b)[:,3]
        for k,row in enumerate(b):
            if row[0] not in wanted or k<1:
                continue
            item=[int(row[0]),float((row[4]-row[1])*10000)]
            trade=m.trade_outcome(b,k-1,label_spec,atr)
            if trade:
                item.extend(float(r['net']) for r in trade)
            result['outcomes'].append(item)
    return result


if __name__=='__main__':
    REQ=json.loads(sys.stdin.buffer.readline(1500000))
    if not re.fullmatch('[a-f0-9-]{36}',REQ['id']):
        sys.exit(2)
    ROOT,DATA,MODELS=map(Path,sys.argv[1:4])
    SOURCE=REQ['source']
    DONE=threading.Event()
    threading.Thread(target=heartbeat,daemon=True).start()
    start=time.process_time()
    try:
        import mermaid as m
        import numpy as np
        from threadpoolctl import threadpool_limits
        with threadpool_limits(limits=1):
            answer=run()
        emit(result=answer,cpu=round(time.process_time()-start,3))
    except ImportError:
        emit(error='DEPENDENCIES')
    except PermissionError:
        emit(error='PERMISSION')
    except Exception as exc:
        code=str(exc)
        emit(error=code if isinstance(exc,ValueError) and re.fullmatch('[A-Z_]{3,40}',code) else 'INVALID_DATA_OR_MODEL')
    finally:
        DONE.set()
