import type {ShelfTagColor} from './model';

export const isTagColor=(value:unknown):value is string=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);

function hueAndSaturation(hex:string){
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  const high=Math.max(r,g,b),low=Math.min(r,g,b),range=high-low;
  if(!range)return {hue:0,saturation:0};
  const sector=high===r?(g-b)/range:high===g?(b-r)/range+2:(r-g)/range+4;
  return {hue:(sector*60+360)%360,saturation:range/(1-Math.abs(high+low-1))};
}

function hexFromHsl(hue:number,saturation:number,lightness:number){
  const amplitude=saturation*Math.min(lightness,1-lightness);
  const channel=(offset:number)=>{
    const k=(offset+hue/30)%12;
    const value=lightness-amplitude*Math.max(-1,Math.min(k-3,9-k,1));
    return Math.round(value*255).toString(16).padStart(2,'0');
  };
  return '#'+[0,8,4].map(channel).join('');
}

export function tagColorFromText(text:string):ShelfTagColor{
  const {hue,saturation}=hueAndSaturation(text);
  return {text,background:hexFromHsl(hue,Math.min(.35,saturation*.4),.9)};
}

export function generateTagColors(primary:string):ShelfTagColor[]{
  const {hue}=hueAndSaturation(primary);
  return Array.from({length:8},(_,i)=>{
    const h=(hue+i*45)%360;
    return {text:hexFromHsl(h,.75,.45),background:hexFromHsl(h,.35,.9)};
  });
}
