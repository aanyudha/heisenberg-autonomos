"""EURUSD research. Timestamps are UTC opening milliseconds unless noted."""
import hashlib
import json
import sys
import time
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import TimeSeriesSplit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

HOUR = 3600000
PERIOD = dict(H1=HOUR, M15=HOUR//4, M5=HOUR//12, M30=HOUR//2, H4=4*HOUR, D1=24*HOUR)
NAMES = 'fast_atr slow_atr ema_gap rsi atr_ratio body upper_wick lower_wick return momentum range20 support resistance'.split()
COST = 1.5
SEED = 54
SPEC = dict(spread=.5, commission=.7, slippage=.1, latency=.2, swap=0., tick=.00001,
            lot=.01, step=.01, minimum=.01, maximum=100., tickValue=1.)
PARAM = dict(seed=54, logisticIterations=500, trees=64, depth=5, leaf=10, iterations=50,
             nodes=7, ema=[20,50], rsi=[14,30,70], atr=14, warmup=200, horizon=6,
             stopATR=1.5, targetR=2, timeout=6, votes=2, price="bid close",
             label="triple-barrier net")
# Labels and A metrics are the simulated trade itself (SL stopATR, TP targetR,
# timeout H1, stop first on ambiguous bars). Before Section 60 they were the
# next H1 open-to-close move, which the trade never realised.
LABEL = PARAM['label']
SESSIONS = (('asia',0,7),('london',7,12),('overlap',12,16),('newYork',16,21),('late',21,24))
EXITS = ('target','stop','gap','timeout')
VERSIONS = dict(python=sys.version.split()[0], sklearn=sklearn.__version__, numpy=np.__version__)


def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()


def synthetic():
    rng = np.random.default_rng(SEED)
    o = 1.1 + np.cumsum(rng.normal(0,.0005,1200))
    c = o + rng.normal(0,.0005,len(o))
    return np.column_stack((1704067200000 + np.arange(len(o))*HOUR,o,
                            np.maximum(o,c)+.0001,np.minimum(o,c)-.0001,c))


def simulation(n):
    if not 2400 <= n <= 3500:
        raise ValueError("SIMULATION_LIMIT")
    rng = np.random.default_rng(SEED)
    p = 1.1+np.cumsum(rng.normal(0,.00013,n*12+1))
    result = {}
    for k,ms in PERIOD.items():
        step = ms//PERIOD['M5']
        a = np.lib.stride_tricks.sliding_window_view(p,step+1)[::step]
        result[k] = np.column_stack((1704067200000+np.arange(len(a))*ms,a[:,0],
                    a.max(1)+.00002,a.min(1)-.00002,a[:,-1])).tolist()
    return result


def check(b,ms=HOUR):
    if b.ndim!=2 or b.shape[1]!=5 or len(b)>60000 or not len(b) or not np.isfinite(b).all():
        raise ValueError('INVALID_ROWS')
    t,o,h,l,c = b.T
    if (np.any(t%min(ms,900000)) or np.any(t<1e12) or np.any(t+ms>time.time()*1000)
        or np.any(np.diff(t)<ms) or np.any(l<=0) or np.any(h>10)
        or np.any(l>np.minimum(o,c)) or np.any(h<np.maximum(o,c))):
        raise ValueError('INVALID_TIME_OR_OHLC')


def indicators(b):
    fast = slow = b[0,4]
    prev = b[0,1]
    pos = neg = total = 0.
    ranges, out = [], []
    for i,(_,o,h,l,c) in enumerate(b):
        fast += 2/21*(c-fast)
        slow += 2/51*(c-slow)
        n = max(1,min(14,i))
        pos += (max(c-prev,0)-pos)/n
        neg += (max(prev-c,0)-neg)/n
        rsi = 100*pos/(pos+neg) if pos+neg else 50
        ranges.append(max(h,prev)-min(l,prev))
        total += ranges[-1]-(ranges[i-14] if i>=14 else 0.)
        out.append([fast,slow,rsi,total/min(i+1,14)])
        prev = c
    return np.array(out)


def features(b):
    f,s,r,a = indicators(b).T
    _,o,h,l,c = b.T
    scale=np.maximum(a,1e-10)
    prior=np.maximum(0,np.arange(len(c))-1)
    lag=np.maximum(0,np.arange(len(c))-6)
    lows=np.lib.stride_tricks.sliding_window_view(np.pad(l,(20,0),mode='edge'),20)[:-1].min(1)
    highs=np.lib.stride_tricks.sliding_window_view(np.pad(h,(20,0),mode='edge'),20)[:-1].max(1)
    return np.column_stack(((c-f)/scale,(c-s)/scale,(f-s)/scale,r,a/c,(c-o)/scale,
        (h-np.maximum(o,c))/scale,(np.minimum(o,c)-l)/scale,c/c[prior]-1,c/c[lag]-1,
        (highs-lows)/scale,(c-lows)/scale,(highs-c)/scale))


def stale_frame(available,j,t,ms,opens):
    """Section 60 M6: is the latest closed bar of a frame too old at decision t?

    available: closing times of the frame, j: index of the latest bar closed at
    or before t, opens: H1 opening times. Frames up to one hour keep the
    wall-clock rule: the decision's own H1 bar proves the market traded. For
    longer frames a bar counts as missing only if the market traded (an H1 bar
    opened) inside a frame window that had to close by t. Weekend and holiday
    gaps are therefore not missing data, a genuinely absent bar still is, and
    only bars that opened before t are consulted (no look-ahead)."""
    t=np.asarray(t,dtype=float)
    last=available[np.maximum(0,np.asarray(j))]
    if ms<=HOUR:
        return t-last>=ms
    k=np.searchsorted(opens,last,side='left')
    h0=np.where(k<len(opens),opens[np.minimum(k,len(opens)-1)],np.inf)
    h0=np.where(h0<t,h0,np.inf)
    end=last+(np.floor((np.minimum(h0,t)-last)/ms)+1)*ms
    return np.isfinite(h0)&(end<=t)


def join(frames,spread=None):
    b=frames['H1']
    t=b[:,0]+HOUR
    valid=np.arange(len(t))>=199
    names, parts=[],[]
    for k,ms in PERIOD.items():
        if k not in frames:
            continue
        bars=frames[k]
        check(bars,ms)
        available=bars[:,0]+ms
        j=np.searchsorted(available,t,side='right')-1
        idx=np.maximum(0,j)
        # Never carry an earlier frame beyond its next expected availability
        # while the market traded (Section 60: session gaps are not missing).
        valid &= (j>=59) & ~stale_frame(available,j,t,ms,b[:,0])
        if k=='H1':
            valid &= (bars[:,2]>bars[:,3])
        parts.append(features(bars)[idx])
        names.extend(k+'.'+name for name in NAMES)
    hour=t/HOUR%24
    parts.append(np.column_stack([np.cos(hour*np.pi/12),np.sin(hour*np.pi/12)]))
    names.extend(['hourCos','hourSin'])
    if spread is not None:
        parts.append(np.full((len(b),1),spread))
        names.append('spreadPips')
    return np.column_stack(parts),valid,names


def targets(b,x,valid,cost):
    if not np.isfinite(cost) or cost<0:
        raise ValueError('INVALID_COST')
    i=np.flatnonzero(valid[:-1] & (np.diff(b[:,0])==HOUR))
    move=(b[i+1,4]-b[i+1,1])*10000
    y=np.where(move>cost,1,np.where(move < -cost,-1,0))
    return x[i],y,move,b[i,0]+HOUR,i


def full_paths(b,i):
    """Decisions whose six following H1 bars exist and are consecutive."""
    i=np.asarray(i,dtype=int)
    run=np.r_[0,np.cumsum(np.diff(b[:,0])==HOUR)]
    ok=i+6<len(b)
    ok[ok]=run[i[ok]+6]-run[i[ok]]==6
    return ok


def trade_outcome(b,j,spec,atr=None):
    """BUY and SELL results of the trade decided after H1 bar j, or None.

    Entry at the open of bar j+1, risk stopATR x ATR of bar j (known at the
    decision), executable prices cross the spread once. None while the six
    bars are not all closed or the path has a session gap."""
    if not full_paths(b,[j])[0]:
        return None
    if atr is None:
        atr=indicators(b[:j+1])[:,3]
    return [simulate_exit(b,j,side,atr[j],spec,'hold') for side in (-1,1)]


def trade_targets(b,x,valid,spec):
    """Triple-barrier labels from the simulated trade itself.

    y=1 when the BUY trade ends with positive net pips, y=-1 when the SELL
    trade does, else 0. With costs and stop-first both cannot be positive.
    The outcome table keeps both sides so any action can be scored."""
    i=np.flatnonzero(valid[:-1] & (np.diff(b[:,0])==HOUR))
    i=i[full_paths(b,i)]
    atr=indicators(b)[:,3]
    net=np.zeros((len(i),2)); gross=np.zeros((len(i),2))
    hours=np.zeros((len(i),2),dtype=int); ambiguous=np.zeros((len(i),2),dtype=bool)
    reason=np.empty((len(i),2),dtype=object)
    for n,j in enumerate(i):
        for s,r in enumerate(trade_outcome(b,j,spec,atr)):
            net[n,s],gross[n,s],hours[n,s]=r['net'],r['gross'],r['hours']
            ambiguous[n,s],reason[n,s]=r['ambiguous'],r['reason']
    y=np.where(net[:,1]>0,1,np.where(net[:,0]>0,-1,0))
    t=b[i,0]+HOUR
    out=dict(net=net,gross=gross,hours=hours,ambiguous=ambiguous,reason=reason,y=y,t=t,
             move=(b[i+1,4]-b[i+1,1])*10000 if len(i) else np.zeros(0))
    return x[i],y,out,t,i


def _pf(p):
    loss=-p[p<0].sum()
    return float(p[p>0].sum()/loss) if loss else None


def _mean(p):
    return float(p.mean()) if len(p) else None


def trade_metrics(actions,out,rows=None):
    """Scores of simulated trades plus the baselines needed to read them.

    precision is the share of signals whose own trade ended with positive net
    pips. baseline is a random side on the same bars: its precision, net per
    trade and profit factor. gross figures exclude every cost."""
    a=np.asarray(actions,dtype=int)
    r=np.arange(len(a)) if rows is None else np.asarray(rows,dtype=int)
    col=(a>0).astype(int)
    active=a!=0
    net=np.where(active,out['net'][r,col],0.)
    gross=np.where(active,out['gross'][r,col],0.)
    y=out['y'][r]
    base=scores(a,net,y)
    both,bothGross=out['net'][r][active],out['gross'][r][active]
    n=int(active.sum())
    hour=(out['t'][r]//HOUR)%24
    reason=out['reason'][r,col]

    def part(mask):
        mask=mask&active
        return dict(trades=int(mask.sum()),
                    precision=float((a[mask]==y[mask]).mean()) if mask.any() else None,
                    mean_per_trade=_mean(net[mask]),profitFactor=_pf(net[mask]),
                    grossProfitFactor=_pf(gross[mask]))
    base.update(
        basis=LABEL,
        grossProfitFactor=_pf(gross[active]),gross_per_trade=_mean(gross[active]),
        cost_per_trade=_mean((gross-net)[active]),
        tradeStandardError=float(net[active].std(ddof=1)/np.sqrt(n)) if n>1 else None,
        baseline=dict(precision=float(((both>0).sum(1)/2).mean()) if n else None,
                      mean_per_trade=_mean(both.ravel()),profitFactor=_pf(both.ravel()),
                      grossProfitFactor=_pf(bothGross.ravel())),
        sides=dict(BUY=part(a>0),SELL=part(a<0)),
        sessions={k:part((hour>=lo)&(hour<hi)) for k,lo,hi in SESSIONS},
        exits={k:dict(share=float((reason[active]==k).mean()) if n else None,
                      mean=_mean(net[active&(reason==k)])) for k in EXITS},
        ambiguous=int(out['ambiguous'][r,col][active].sum()))
    return base


def dataset(b,cost):
    x,v,_=join({'H1':b})
    result=targets(b,x,v,cost)
    if len(b)<600 or len(result[0])<350:
        raise ValueError("INSUFFICIENT_DATA")
    return result[:4]


def metrics(actions,move,cost):
    a=np.asarray(actions)
    pnl=a*move-(a!=0)*cost
    return scores(a,pnl,np.where(move>cost,1,np.where(move < -cost,-1,0)))


def scores(a,pnl,y):
    active=a!=0
    curve=np.r_[0.,pnl.cumsum()]
    losses=-pnl[pnl<0].sum()
    hit=((a==y)&active).sum()
    return dict(trades=int(active.sum()),net_pips=float(pnl.sum()),expectancy=float(pnl.mean()),
        coverage=float(active.mean()),wait=float(1-active.mean()),
        precision=float(hit/active.sum()) if active.any() else None,
        recall=float(hit/(y!=0).sum()) if (y!=0).any() else None,
        profitFactor=float(pnl[pnl>0].sum()/losses) if losses else None,
        standardError=float(pnl.std(ddof=1)/np.sqrt(len(pnl))) if len(pnl)>1 else None,
        mean_per_trade=float(pnl[active].mean()) if active.any() else None,
        max_closed_drawdown_pips=float((np.maximum.accumulate(curve)-curve).max()))


def learners():
    return dict(logistic=make_pipeline(StandardScaler(),LogisticRegression(max_iter=500)),
        forest=RandomForestClassifier(n_estimators=64,max_depth=5,min_samples_leaf=10,n_jobs=1,random_state=54),
        boosting=HistGradientBoostingClassifier(max_iter=50,max_leaf_nodes=7,early_stopping=False,random_state=54))


def direction(z):
    return np.where((z[:,0]>0)&(z[:,2]>0),1,np.where((z[:,0]<0)&(z[:,2]<0),-1,0))


def combine(votes,x,names):
    v=np.stack(list(votes.values()))
    votes['majority']=((v==1).sum(0)>=2).astype(int)-((v==-1).sum(0)>=2).astype(int)
    def signal(z):
        d=direction(z)
        return np.where((z[:,3]>30)&(z[:,3]<70)&(d*(z[:,3]-50)>0),d,0)
    a=signal(x)
    votes['ema_rsi']=a
    if 'M15.fast_atr' in names:
        timing=signal(x[:,names.index('M15.fast_atr'):])
        votes['section53_alignment']=np.where(a==timing,a,0)
    votes['wait']=np.zeros(len(x),int)
    return votes


# Data-only format. No pickle, object reconstruction, imports or executable model code.
def export(models):
    scaler,lr=models['logistic'].steps
    scaler,lr=scaler[1],lr[1]
    forest=models['forest']
    boost=models['boosting']
    trees=[]
    for estimator in forest.estimators_:
        t=estimator.tree_
        trees.append([t.children_left.tolist(),t.children_right.tolist(),t.feature.tolist(),
                      t.threshold.tolist(),t.value[:,0,:].tolist()])
    rounds=[]
    for iteration in boost._predictors:
        rounds.append([[[int(n['left']),int(n['right']),int(n['feature_idx']),float(n['num_threshold']),
                         float(n['value'])] for n in tree.nodes] for tree in iteration])
    return dict(classes=lr.classes_.tolist(),mean=scaler.mean_.tolist(),scale=scaler.scale_.tolist(),
        coef=lr.coef_.tolist(),bias=lr.intercept_.tolist(),trees=trees,base=boost._baseline_prediction[0].tolist(),rounds=rounds)


def predict(model,x,names):
    classes=np.array(model['classes'])
    def classes_for(z):
        return classes[(z[:,0]>0).astype(int) if z.shape[1]==1 else z.argmax(1)]
    lr=((x-model['mean'])/model['scale'])@np.array(model['coef']).T+model['bias']
    forest=np.zeros((len(x),len(classes)))
    boost=np.tile(model['base'],(len(x),1))
    for i,row in enumerate(x):
        for left,right,feat,cut,value in model['trees']:
            j=0
            while left[j]>=0:
                j=left[j] if float(np.float32(row[feat[j]]))<=cut[j] else right[j]
            forest[i]+=value[j]
        for iteration in model['rounds']:
            for k,tree in enumerate(iteration):
                node=tree[0]
                while node[0]:
                    node=tree[node[0] if row[node[2]]<=node[3] else node[1]]
                boost[i,k]+=node[4]
    return combine(dict(logistic=classes_for(lr),forest=classes[forest.argmax(1)],boosting=classes_for(boost)),x,names)


def purge(indices,ends,first):
    return indices[ends[indices]<first]


RULES = ('hold','early','breakEven','trailing')


def simulate_exit(b,i,side,atr,spec,rule):
    from costs import settlement
    tick=spec['tick']
    # Work in integer ticks. The executable quote includes the spread once.
    spread=spec['spread']/10000
    entry=round((b[i+1,1]+(spread if side>0 else 0))/tick)
    risk=max(1, int(np.ceil(1.5*atr/tick-1e-9)))
    stop=-risk
    for j in range(1,7):
        o,h,l,c=b[i+j,1:]
        shift=spread if side<0 else 0
        first,high,low,close=[(round((float(px)+shift)/tick)-entry)*side for px in (o,h,l,c)]
        lo,hi=sorted((low,high))
        ambiguous=False
        if first<=stop:
            gain,reason=first,'gap' if first<stop else 'stop'
        elif first>=2*risk:
            gain,reason=2*risk,'target'
        elif lo<=stop:
            ambiguous=hi>=2*risk
            gain,reason=stop,'stop'
        elif hi>=2*risk:
            gain,reason=2*risk,'target'
        elif j==6 or (rule=='early' and close<0):
            gain,reason=close,'timeout' if j==6 else 'early'
        else:
            # Changes based on the close become active on the next bar.
            if rule=='breakEven' and close>=risk:
                stop=0
            if rule=='trailing':
                stop=max(stop,close-risk)
            continue
        return dict(**settlement(gain*tick*10000,side,j,spec,b[i+1,0]), hours=j,
                    ambiguous=ambiguous, reason=reason, risk=risk*tick)


def exit_pips(b,i,side,atr,spec,rule):
    if not side:
        return 0.,0
    outcome=simulate_exit(b,i,side,atr,spec,rule)
    return outcome['net'],outcome['hours']


def benchmark_b(b,i,actions,spec,paths=None):
    if spec is None:
        return None
    atr=indicators(b)[:,3]
    available=[(n,j) for n,j in enumerate(i) if j+6<len(b)
               and np.all(np.diff(b[j:j+7,0])==HOUR)]
    if not available:
        return None
    cache={}
    for n,j in available:
        sides=[int(a[n]) for a in actions.values()]
        if not any(sides):
            continue
        fills=[]
        for side in (-1,1):
            series=[]
            if side in sides:
                for rule in RULES:
                    r=simulate_exit(b,j,side,atr[j],spec,rule)
                    cache[j,side,rule]=r
                    series.append([r['hours'],r['usd']])
            fills.append(series)
        if paths is not None:
            paths.append([int(b[j+1,0]),float(b[j+1,1]),r['risk'],sides,*fills])
    output={}
    for k,a in actions.items():
        output[k]={}
        for rule in RULES:
            results=[cache[j,int(a[n]),rule] for n,j in available if a[n]]
            totals={key:sum(r[key] for r in results) for key in ('gross','net','costs','ambiguous')}
            cash=all(spec.get(key,spec['tickValue']) for key in ('tickValueProfit','tickValueLoss'))
            output[k][rule]=dict(n=len(available),active=len(results),excluded=len(i)-len(available),
                heldHours=sum(r['hours'] for r in results),**totals,
                usd=sum(r['usd'] for r in results) if cash else None)
    return output


def windows(t, horizon):
    ends=t+horizon*HOUR
    boundary=int(len(t)*.8)
    development=purge(np.arange(boundary),ends,t[boundary])
    return ends,development,np.arange(boundary,len(t))


def experiment(b,joined,cost,source,spec=None,progress=lambda _:None):
    raw,valid,names=joined
    # Without an explicit contract (observed A) labels use the fixed default
    # contract, so owner cost revisions never change labels or lineage.
    label_spec=spec if spec else SPEC
    x,y,out,t,i=trade_targets(b,raw,valid,label_spec)
    if len(b)<600 or len(x)<350:
        raise ValueError('INSUFFICIENT_DATA')
    # Every label can depend on six H1 bars after the decision. Purge them.
    ends,development,hold=windows(t,PARAM['horizon'])
    folds,pooled,actual=[],{},[]
    splits=list(TimeSeriesSplit(n_splits=4).split(development))+[(development,hold)]
    with threadpool_limits(limits=1):
        for index,(train,test) in enumerate(splits):
            train=purge(train,ends,t[test[0]])
            if len(np.unique(y[train]))<2:
                raise ValueError('INSUFFICIENT_CLASSES')
            models=learners()
            votes={k:m.fit(x[train],y[train]).predict(x[test]) for k,m in models.items()}
            votes=combine(votes,x[test],names)
            result=dict(train_n=len(train),test_n=len(test),
                trainingClasses=[int((y[train]==k).sum()) for k in (-1,0,1)],
                testClasses=[int((y[test]==k).sum()) for k in (-1,0,1)],
                last_train_outcome_ms=int(ends[train[-1]]),
                first_test_decision_ms=int(t[test[0]]),last_test_decision_ms=int(t[test[-1]]),
                scores={k:trade_metrics(a,out,test) for k,a in votes.items()})
            progress(20+index*14)
            if index<4:
                actual.extend(test)
                for k,a in votes.items():
                    pooled.setdefault(k,[]).extend(a)
                folds.append(result)
    artifact=export(models)
    rebuilt=predict(artifact,x[hold],names)
    if any(not np.array_equal(v,rebuilt[k]) for k,v in votes.items()):
        raise ValueError("MODEL_PARITY")
    importance=sorted(zip(names,models['forest'].feature_importances_.tolist()),key=lambda a:-a[1])[:10]
    report=dict(name='Mermaid',version=1,source=source,execution_allowed=False,libraries=VERSIONS,
        features=names,params=PARAM,cost_pips=cost,contract=spec,folds=folds,holdout=result,
        basis=dict(label=LABEL,metric='simulated trade net pips',stopATR=PARAM['stopATR'],
                   targetR=PARAM['targetR'],timeoutH1=PARAM['timeout'],ambiguous='stop first',
                   costPips=float(sum(label_spec[k] for k in ('spread','commission','slippage','latency'))),
                   costSource='contract' if spec else 'default contract, not measured',
                   classes=[int((y==k).sum()) for k in (-1,0,1)]),
        combined={k:trade_metrics(np.array(a),out,np.array(actual,dtype=int)) for k,a in pooled.items()},
        exits=benchmark_b(b,i[hold],votes,spec),importance=importance)
    return report,artifact


def evaluate(b,cost,source):
    return experiment(b,join({'H1':b}),cost,source)[0]
