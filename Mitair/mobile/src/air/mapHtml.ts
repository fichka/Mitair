import type { IncidentImpact, Station } from "./types";

export type MapLayer = "aqi" | "pm25" | "pm10" | "temperature" | "wind" | "precipitation";

function colorForAqi(aqi: number): string {
  if (aqi <= 50) return "#76C94F";
  if (aqi <= 100) return "#F6C445";
  if (aqi <= 150) return "#F59A42";
  if (aqi <= 200) return "#F06464";
  return "#A85AB8";
}

function markerValue(point: Station, layer: MapLayer): string {
  if (layer === "pm25") return `${Math.round(point.pm25)}`;
  if (layer === "pm10") return `${Math.round(point.pm10 ?? 0)}`;
  if (layer === "temperature") return `${Math.round(point.temperature ?? 0)}°`;
  if (layer === "wind") return `${Math.round(point.wind_kph ?? 0)}`;
  if (layer === "precipitation") return `${Math.round(point.precipitation ?? 0)}`;
  return String(Math.round(point.aqi));
}

function markerColor(point: Station, layer: MapLayer): string {
  if (layer === "pm25") return colorForAqi(Math.round(point.pm25 * 3));
  if (layer === "pm10") return colorForAqi(Math.round((point.pm10 ?? 0) * 1.6));
  if (layer === "temperature") return (point.temperature ?? 0) >= 30 ? "#F06E57" : (point.temperature ?? 0) >= 20 ? "#F5B74A" : "#5CB5E8";
  if (layer === "wind") return (point.wind_kph ?? 0) >= 25 ? "#6F62C9" : "#58A9D3";
  if (layer === "precipitation") return (point.precipitation ?? 0) > 0 ? "#4589D7" : "#B8CFD8";
  return colorForAqi(point.aqi);
}

export function buildMapHtml(
  points: Station[],
  selectedId?: number,
  layer: MapLayer = "aqi",
  compact = false,
  routeGeometry: number[][] = [],
  impactZones: IncidentImpact["zones"] = [],
  impactMeta?: { summary_text: string; confidence: number },
): string {
  const safePoints = points.map((point) => ({
    ...point,
    markerValue: markerValue(point, layer),
    markerColor: markerColor(point, layer),
  }));
  const serialized = JSON.stringify(safePoints).replace(/</g, "\\u003c");
  const serializedRoute = JSON.stringify(routeGeometry).replace(/</g, "\\u003c");
  const serializedZones = JSON.stringify(impactZones).replace(/</g, "\\u003c");
  const serializedMeta = JSON.stringify(impactMeta ?? null).replace(/</g, "\\u003c");
  const unit = layer === "aqi" ? "US AQI" : layer === "pm25" ? "PM2.5 µg/m³" : layer === "pm10" ? "PM10 µg/m³" : layer === "temperature" ? "°C" : layer === "wind" ? "km/h" : "mm";
  return `<!doctype html>
<html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin=""/>
<style>
html,body,#map{height:100%;width:100%;margin:0;background:#dceaf1;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.leaflet-control-attribution{font-size:8px}.aq-marker{width:42px;height:42px;border:4px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#17324a;font-size:12px;font-weight:800;box-shadow:0 5px 14px rgba(23,50,74,.28);transition:transform .15s}.aq-marker.selected{border-color:#17324a;transform:scale(1.16)}.leaflet-div-icon{background:transparent;border:0}.popup{min-width:190px}.popup h3{margin:0 0 2px;font-size:17px;color:#17324a}.popup .country{font-size:11px;color:#718493}.popup .metrics{display:flex;gap:14px;margin:12px 0}.popup .metric strong{display:block;font-size:17px;color:#17324a}.popup .metric span{font-size:9px;color:#718493}.popup button{border:0;border-radius:11px;background:#238fd0;color:#fff;font-weight:700;padding:9px 12px;width:100%;cursor:pointer}.legend{position:absolute;z-index:999;left:12px;bottom:${compact ? 12 : 18}px;background:rgba(255,255,255,.92);border-radius:12px;padding:8px 11px;color:#17324a;font-size:10px;font-weight:700;box-shadow:0 4px 14px rgba(23,50,74,.12)}.zone-chip{background:rgba(23,50,74,.9);color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:8px;white-space:nowrap;box-shadow:0 2px 6px rgba(23,50,74,.32)}
</style></head><body><div id="map"></div><div class="legend">${unit} · live global layer</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<script>
const points=${serialized}; const selected=${selectedId ?? "null"}; const route=${serializedRoute}; const impactZones=${serializedZones}; const impactMeta=${serializedMeta};
const map=L.map('map',{zoomControl:!${compact}}).setView([20,15],2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OpenStreetMap'}).addTo(map);
function choose(point,details){const message={type:details?'airguardian-map-details':'airguardian-map-select',id:point.id,slug:point.slug};window.parent.postMessage(message,'*');if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(message));}
const bounds=[];
points.forEach(point=>{const icon=L.divIcon({className:'',html:'<div class="aq-marker '+(point.id===selected?'selected':'')+'" style="background:'+point.markerColor+'">'+point.markerValue+'</div>',iconSize:[50,50],iconAnchor:[25,25]});const marker=L.marker([point.latitude,point.longitude],{icon}).addTo(map);bounds.push([point.latitude,point.longitude]);marker.bindPopup('<div class="popup"><h3>'+point.name+'</h3><div class="country">'+(point.country||point.district||'')+'</div><div class="metrics"><div class="metric"><strong>'+point.aqi+'</strong><span>US AQI</span></div><div class="metric"><strong>'+point.pm25+'</strong><span>PM2.5 µg/m³</span></div><div class="metric"><strong>'+Math.round(point.temperature||0)+'°</strong><span>temperature</span></div></div><button id="details-'+point.id+'">View details</button></div>');marker.on('click',()=>{choose(point,false);setTimeout(()=>{const button=document.getElementById('details-'+point.id);if(button)button.onclick=()=>choose(point,true)},20)});});
if(route.length>1){const latLngs=route.map(pair=>[pair[1],pair[0]]);L.polyline(latLngs,{color:'#102C3D',weight:7,opacity:.86,lineCap:'round',lineJoin:'round'}).addTo(map);L.polyline(latLngs,{color:'#7ED4C2',weight:3,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);latLngs.forEach(pair=>bounds.push(pair));}
function zoneStyle(h){if(h<=0)return{color:'#E23B1A',fill:'#F0472A',fillOpacity:.42,weight:2};if(h<=30)return{color:'#F0662A',fill:'#F5732E',fillOpacity:.30,weight:2};if(h<=60)return{color:'#F59A42',fill:'#F5A44E',fillOpacity:.20,weight:2};return{color:'#F5C08A',fill:'#F7CE9E',fillOpacity:.12,weight:1.5};}
function chipLabel(h){return h<=0?'now':(h<60?('+'+h+'m'):('+'+(h/60)+'h'));}
function zonePopup(){return impactMeta?('<div class="popup"><h3>Predicted spread</h3><div class="country">'+Math.round(impactMeta.confidence*100)+'% confidence</div><p style="font-size:12px;color:#31506a;margin:8px 0 0;line-height:1.4">'+impactMeta.summary_text+'</p></div>'):'';}
const zoneBounds=[];
[...impactZones].sort((a,b)=>b.horizon_minutes-a.horizon_minutes).forEach(z=>{const st=zoneStyle(z.horizon_minutes);let anchor;if(!z.polygon||z.polygon.length<3){const circle=L.circle([z.centroid_lat,z.centroid_lon],{radius:350,color:st.color,weight:st.weight,opacity:.9,fillColor:st.fill,fillOpacity:st.fillOpacity}).addTo(map);if(impactMeta)circle.bindPopup(zonePopup());anchor=[z.centroid_lat,z.centroid_lon];zoneBounds.push(anchor);}else{const poly=L.polygon(z.polygon,{color:st.color,weight:st.weight,opacity:.9,fillColor:st.fill,fillOpacity:st.fillOpacity}).addTo(map);if(impactMeta)poly.bindPopup(zonePopup());z.polygon.forEach(v=>zoneBounds.push(v));let apex=z.polygon[0],tip=z.polygon[0],bd=-1;z.polygon.forEach(p=>{const d=(p[0]-apex[0])*(p[0]-apex[0])+(p[1]-apex[1])*(p[1]-apex[1]);if(d>bd){bd=d;tip=p;}});anchor=tip;}const chip=L.divIcon({className:'',html:'<div class="zone-chip">'+chipLabel(z.horizon_minutes)+'</div>',iconSize:[1,1],iconAnchor:[0,0]});L.marker(anchor,{icon:chip,interactive:false}).addTo(map);});
if(zoneBounds.length){map.fitBounds(zoneBounds,{padding:[50,50],maxZoom:13});}
else if(bounds.length===1)map.setView(bounds[0],10);else if(bounds.length>1)map.fitBounds(bounds,{padding:[35,35],maxZoom:${routeGeometry.length ? 14 : compact ? 7 : 5}});
</script></body></html>`;
}
