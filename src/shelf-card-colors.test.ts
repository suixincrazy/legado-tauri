import {expect,it} from 'vitest';
import {cardBackground,cardPalette,shelfCardStyle} from './shelf-card-colors';
import {DEFAULT_SETTINGS} from './model';
import {dayTheme,nightTheme,relativeLuminance} from './theme-model';

it('composites ARGB on the selected surface while following system appearance and custom themes',()=>{
  const prefs={...DEFAULT_SETTINGS,themeMode:'system' as const,
    themeDay:{...dayTheme,backgroundColor:'#EEFFFFFF'},themeNight:{...nightTheme,backgroundColor:'#000000'},
    shelfCardColor:'#800020FF',shelfCardColorDark:'#80FF0000'};
  expect(shelfCardStyle(prefs,true)?.['--card-bg']).toBe('#7f8fff');
  expect(shelfCardStyle({...prefs,dark:true},true)?.['--card-bg']).toBe('#800000');
  expect(cardBackground('#003300FF','#112233')).toBe('#112233');
  expect(shelfCardStyle(prefs,false)).toBeUndefined();
  expect(shelfCardStyle({...prefs,shelfCardColor:null},true)).toBeUndefined();
  expect(shelfCardStyle({...prefs,shelfCardColor:'invalid'},true)).toBeUndefined();
});

it('keeps primary and secondary text readable on saturated and intermediate card colors',()=>{
  const gray=Array.from({length:256},(_,index)=>'#'+index.toString(16).padStart(2,'0').repeat(3));
  for(const bg of [...gray,'#FF0000','#00FF00','#0000FF','#672777','#FCE39B']){
    const {text,secondary}=cardPalette(bg);
    for(const ink of [text,secondary]){
      const a=relativeLuminance(bg),b=relativeLuminance(ink);
      expect((Math.max(a,b)+.05)/(Math.min(a,b)+.05),bg+' with '+ink).toBeGreaterThanOrEqual(4.5);
    }
  }
});
