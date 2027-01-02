import type {Locale} from '@/i18n/locales';
import type {GroupLeg} from './overseas';
import {airportZones,endpoints,joinRoute,reverseRoute} from './flightRoute';

const labels={
  'zh-Hant':['出發地','目的地','帶入反向航線'],
  'zh-Hans':['出发地','目的地','带入反向航线'],
  en:['From','To','Use reverse route'],
  ja:['出発地','目的地','逆の経路を使用'],
  ko:['출발지','도착지','역방향 경로 적용'],
};

export function FlightRouteFields({locale,leg,other,disabled,error,change}:{
  locale:Locale;leg:GroupLeg;other?:GroupLeg;disabled:boolean;error?:string;change:(route:string)=>void
}) {
  const copy=labels[locale];
  const pair=endpoints(leg.route)??['',''];
  const reverse=reverseRoute(other);
  const list='airports-'+leg.direction;
  return <div className="grid min-w-0 grid-cols-2 gap-3 sm:col-span-2">
    {pair.map((value,index)=><label key={index} className="grid min-w-0 content-start gap-1 text-sm">
      <span className="font-medium">{copy[index]}</span>
      <input className="h-11 min-w-0 w-full rounded-xl border border-line bg-paper px-3" list={list}
        value={value} required disabled={disabled} maxLength={80} autoComplete="off"
        aria-invalid={!!error||undefined} aria-describedby={error?list+'-error':undefined}
        onChange={e=>{
          const next=e.target.value;
          const pasted=endpoints(next);
          change(pasted?joinRoute(pasted[0],pasted[1]):index?joinRoute(pair[0],next):joinRoute(next,pair[1]));
        }}/>
    </label>)}
    <datalist id={list}>{Object.keys(airportZones).map(code=><option value={code} key={code}/>)}</datalist>
    {reverse&&!leg.route&&<button type="button" disabled={disabled} className="col-span-2 min-h-11 text-start text-sm font-semibold underline underline-offset-4" onClick={()=>change(reverse)}>{copy[2]} · {reverse}</button>}
    {error&&<small className="col-span-2 text-danger" id={list+'-error'}>{error}</small>}
  </div>;
}
