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


def history_rows(with_offset=False):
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


def reasons(b, valid):
    """Partition every rejected decision slot: warmup, gap, then frames."""
    warm = np.arange(len(b) - 1) < 199
    gap = np.diff(b[:, 0]) != m.HOUR
    return dict(warmup=int(warm.sum()),
                gap=int((~warm & gap).sum()),
                frames=int((~warm & ~gap & ~valid[:-1]).sum()))


def inputs():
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
            or clock['checkedAt']-q['at']!=clock['tickAgeMs'] or not 0<=clock['tickAgeMs']<=10000):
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
            last=old[-1][5] if old else 0
            delta=[[ *r,stamp] for r,stamp in zip(rows,snap['rawTimes'][key]) if stamp>last]
            merged=(old+delta)[-min(54000,max(600,4500*m.HOUR//m.PERIOD[key])):]
            m.check(np.asarray(merged,float)[:,:5],m.PERIOD[key])
            prior[key]=merged
        save(path,prior)
    # Observed rows stay unmerged on disk; acquired bars join only in memory.
    hist,projection=history_rows(True)
    if hist and projection is None and not any(prior.values()):
        raise ValueError('ARCHIVE_CLOCK_REQUIRED')
    merged=merge_history(prior,hist,projection)
    return ({k:[r[:5] for r in rows] for k,rows in merged.items()},None,'terminal session projection',
            {k:[r[5] for r in rows] for k,rows in merged.items()})


def run():
    op=REQ['op']
    ref=REQ.get('model')
    model=load_model(ref) if ref else None
    health=dict(python=m.VERSIONS['python'],libraries=m.VERSIONS,heartbeat=True,integrity=bool(model))
    if op=='doctor':
        return dict(health=health)
    raw,spec,clock,original=inputs()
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
            mask=(ix<59)|(decision-closed[np.maximum(ix,0)]>=period)
        missing_by_frame[key]=int(mask[199:-1].sum())
        if SOURCE=='observed':
            valid &= ~mask
    cost=sum(spec[k] for k in ('spread','commission','latency','slippage','swap')) if spec else m.COST
    _,y,move,t,idx=m.targets(b,x,valid,cost)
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
                             usable=j>=59 and stamp-opened<2*ms, values=values))
    info=dict(source=SOURCE,hash=fingerprint,clock=clock,first=int(b[0,0]),last=stamp,
              indicators=evidence,
              rows=len(b),usable=len(y),matured=int((t>=REQ.get('since',0)).sum()),rejected=len(b)-1-len(y),cost=cost,contract=spec,
              classes=[int((y==k).sum()) for k in (-1,0,1)],missing=sorted(set(m.PERIOD)-set(frames)),
              gaps=int((gaps>m.HOUR).sum()),longGaps=int((gaps>=40*m.HOUR).sum()),
              reasons=reasons(b,valid),missingByFrame=missing_by_frame,flat=int((b[199:-1,2]==b[199:-1,3]).sum()),
              ready=bool(len(b)>=600 and len(y)>=350 and len(set(y.tolist()))>=2),
              latest=bool(valid[-1]),workspace=REQ['workspace'],basis='EURUSD H1 bid')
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
                        result['forward'][name]=m.metrics(v,move[ok],cost)
        if op in ('collect','predict') and valid[-1] and stamp>=model['until']:
            votes=m.predict(model['weights'],x[[-1]],names)
            action=int(votes['majority'][0])
            direction=int(m.direction(x[[-1]])[0])
            z=np.divide(x[-1]-model['center'],model['std'],out=np.zeros(len(names)),where=np.array(model['std'])>1e-9)
            result['prediction']=dict(at=stamp,action=action,trend=direction,rsi=float(x[-1,3]),
                votes=[int(votes[k][0]) for k in ('logistic','forest','boosting')],
                cost=cost,drift=bool(np.mean(np.abs(z)>3)>.2),next=stamp+m.HOUR)
    if op in ('collect','predict','evaluate'):
        # Matured labels only. The parent links them to saved forecasts by target opening.
        wanted=set(REQ.get('pending',[]))
        result['outcomes']=[[int(row[0]),float((row[4]-row[1])*10000)] for row in b if row[0] in wanted]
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
