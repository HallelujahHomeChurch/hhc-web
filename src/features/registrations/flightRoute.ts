import type {GroupLeg} from './overseas';

// Suggestions only. An unlisted airport or a manually chosen time zone is valid.
export const airportZones: Record<string,string> = {
  TPE:'Asia/Taipei', TSA:'Asia/Taipei', KHH:'Asia/Taipei', RMQ:'Asia/Taipei',
  KUL:'Asia/Kuala_Lumpur', PEN:'Asia/Kuala_Lumpur', SZB:'Asia/Kuala_Lumpur',
  BKI:'Asia/Kuching', KCH:'Asia/Kuching', SIN:'Asia/Singapore', HKG:'Asia/Hong_Kong',
  MFM:'Asia/Macau', NRT:'Asia/Tokyo', HND:'Asia/Tokyo', KIX:'Asia/Tokyo', ICN:'Asia/Seoul',
  BKK:'Asia/Bangkok', DMK:'Asia/Bangkok', CGK:'Asia/Jakarta', MNL:'Asia/Manila',
  PVG:'Asia/Shanghai', CAN:'Asia/Shanghai', PEK:'Asia/Shanghai', SZX:'Asia/Shanghai',
};

export function endpoints(route:string) {
  const match=route.match(/^([A-Za-z]{3})\s*[-–→]\s*([A-Za-z]{3})$/);
  if(match)return [match[1],match[2]];
  const pair=route.split(' → ');
  return pair.length===2?pair:undefined;
}

export function joinRoute(from:string,to:string) {
  if(!from&&!to)return '';
  return /^[a-z]{3}$/i.test(from)&&/^[a-z]{3}$/i.test(to)
    ? (from+'-'+to).toUpperCase() : from+' → '+to;
}

export function withRoute(leg:GroupLeg,route:string): GroupLeg {
  const origin=endpoints(route)?.[0].trim().toUpperCase();
  const previous=endpoints(leg.route)?.[0].trim().toUpperCase();
  const zone=origin&&Object.hasOwn(airportZones,origin)?airportZones[origin]:'';
  const wasSuggested=previous&&leg.zone===airportZones[previous];
  return {...leg,route,zone:!leg.zone||wasSuggested?zone:leg.zone};
}

export function reverseRoute(other?:GroupLeg) {
  const pair=other&&endpoints(other.route);
  return pair?.[0]&&pair[1]?joinRoute(pair[1],pair[0]):'';
}
