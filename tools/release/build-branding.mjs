import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {Resvg} from '@resvg/resvg-js';

const root = resolve(import.meta.dirname, '../../branding');
const read = path => readFileSync(path,'utf8').replaceAll('\r\n','\n').trim();
const json = path => JSON.parse(read(path));
const digest = data => createHash('sha256').update(data);
function write(path, data) {
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,data);
}

// Identity files are intentionally a small SVG subset, including the two wordmark styles.
function identity(dir, name, color) {
  const svg = read(join(dir,'identity',name));
  const clean = svg.replace(/<\/?(?:svg|g|path)(?:\s+(?:xmlns|viewBox|fill|fill-rule|stroke|stroke-width|stroke-linecap|stroke-linejoin|transform|d)="[a-zA-Z0-9.:/#(),\s+-]+")*\s*\/?>/g,'');
  if (clean.trim() || /url\(/i.test(svg) || !svg.startsWith('<svg ') || !svg.endsWith('</svg>')) throw Error('Unsupported SVG: '+name);
  const [x,y,width,height] = /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);
  const paths = [...svg.matchAll(/<path d="([^"]+)"\s*\/>/g)].map(m=>m[1]);
  if (!(width>0 && height>0 && width/height<20 && height/width<20) ||
      (name==='logo.svg' && (x!==0 || y!==0 || !paths.length || svg.replace(/<svg [^>]+>|<\/svg>|<path d="[^"]+"\s*\/>/g,'').trim())))
    throw Error('Invalid mark: '+name);
  const source = svg.replaceAll('currentColor',color);
  const image = new Resvg(source,{font:{loadSystemFonts:false},fitTo:{mode:'width',value:256}});
  const box = image.getBBox();
  if (!box || !box.width || !box.height || box.x < -1 || box.y < -1 ||
      box.x+box.width > width+1 || box.y+box.height > height+1) throw Error('Invalid SVG bounds: '+name);
  return {svg, source, mark:{width,height,paths}};
}

export function webBrand(dir=root) {
  const brand = json(join(dir,'brand.json'));
  if (![brand.color,brand.background].every(s=>/^#[\da-f]{6}$/i.test(s)) ||
      !['logo.svg','app-icon.svg'].includes(brand.icon) ||
      ![brand.desktopInset,brand.androidInset].every(n=>Number.isFinite(n)&&n>=0&&n<.5)) throw Error('Invalid brand');
  const logo = identity(dir,'logo.svg',brand.color);
  const wordmark = identity(dir,'wordmark.svg',brand.color).svg;
  const soft = identity(dir,'wordmark-soft.svg',brand.color).svg;
  return {brand,logo,wordmark,soft};
}

export function buildBranding(target, out, dir=root) {
  const {brand,logo,wordmark} = webBrand(dir);
  const splash = join(dir,'splash');
  const {template,protocol} = json(join(splash,'manifest.json'));
  if (protocol!==1 || !/^[a-z0-9-]+$/.test(template)) throw Error('Unsupported splash');
  const theme = join(splash,template);
  const locales = Object.fromEntries(['zh-CN','en','ja'].map(lang=>[lang,json(join(splash,'locales',lang+'.json'))]));
  const config = json(join(theme,'config.json'));
  const constants = {CONFIG:config,MARK:logo.mark,BRAND:{color:brand.color,background:brand.background},LOCALES:locales};
  const script = ["'use strict';", ...Object.entries(constants).map(([key,value])=>
    'const '+key+' = '+JSON.stringify(value).replaceAll('<','\\u003c')+';'),
    read(join(theme,'particles.js')),read(join(splash,'runtime.js'))].join('\n');
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'sha256-${digest(script).digest('base64')}'">`;
  const html = read(join(theme,'index.html')).replace('{{css}}',()=>read(join(theme,'style.css')))
    .replaceAll('{{background}}',brand.background).replaceAll('{{color}}',brand.color)
    .replace('{{mark}}',()=>logo.source).replace('{{wordmark}}',()=>wordmark).replace('{{policy}}',()=>policy).replace('{{script}}',()=>script);
  if (!html.includes(policy) || !html.includes(script) || /\{\{\w+\}\}/.test(html)) throw Error('Invalid splash template');
  const hash = digest(html).digest('hex');
  const asset = (name,data)=>write(join(out,target==='android'?'assets':'','splash',name),data);
  asset('index.html',html);
  asset('sha256',hash);
  const icon = identity(dir,brand.icon,brand.color);
  function png(image,size,inset,background=false) {
    const inner = image.source.replace('<svg ',`<svg width="${1-inset*2}" height="${1-inset*2}" x="${inset}" y="${inset}" `);
    const base = background ? `<rect width="1" height="1" rx=".21" fill="${brand.background}"/>` : '';
    return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1 1">${base}${inner}</svg>`,{font:{loadSystemFonts:false}}).render().asPng();
  }
  if (target==='desktop') {
    asset('icon.png',png(icon,1024,brand.desktopInset,true));
    asset('logo.png',png(logo,384,0));
    asset('background.txt',brand.background);
  } else if (target==='android') {
    const res = (name,data)=>write(join(out,'res',name),data);
    res('drawable-xxxhdpi/sr_mark.png',png(logo,384,0));
    res('drawable-xxxhdpi/sr_launcher.png',png(icon,432,brand.androidInset));
    res('mipmap-anydpi-v26/sr_icon.xml',`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/sr_base"/><foreground android:drawable="@drawable/sr_launcher"/></adaptive-icon>`);
    res('values/sr_brand.xml',`<resources><color name="sr_base">${brand.background}</color></resources>`);
  } else throw Error('Unknown branding target');
  console.log(target+' splash SHA-256 '+hash);
  return hash;
}

if (import.meta.main) {
  const {logo,wordmark,soft} = webBrand();
  process.stdout.write(JSON.stringify({favicon:logo.source,cut:wordmark,soft}));
}
