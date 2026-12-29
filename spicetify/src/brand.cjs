'use strict';
// One wave mark and one vinyl geometry for the skin, native icon and placeholders.
const wavePath='M3 9.25c5-6 9 6 18 0M3 14.75c5-6 9 6 18 0';
const grooves=[140,126,112,98,84];
function logo(color='currentColor'){return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="${wavePath}"/></svg>`;}
function disc(background=false){return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><radialGradient id="rw-vinyl"><stop stop-color="#19231c"/><stop offset="1" stop-color="#0b100d"/></radialGradient></defs>${background?'<rect width="320" height="320" fill="#111b14"/>':''}<circle cx="160" cy="160" r="158" fill="url(#rw-vinyl)" stroke="#7d986031" stroke-width="1.5"/><g fill="none" stroke="#75896630" stroke-width="1.5">${grooves.map(r=>`<circle cx="160" cy="160" r="${r}"/>`).join('')}</g><circle cx="160" cy="160" r="60" fill="#c5eb91"/><g transform="translate(115 115) scale(3.75)" fill="none" stroke="#172315" stroke-width="1.5" stroke-linecap="round"><path d="${wavePath}"/></g></svg>`;}
function action(name){return `<svg class="rw-add-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${name==='check'?'m6 12 4 4 8-8':'M12 5v14M5 12h14'}"/></svg>`;}
const uri=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
function styles(){return `
.realwave-shell{--rw-disc-art:url("${uri(disc())}")}
.realwave-shell .rw-record,.realwave-shell .rw-mini-record{background:var(--rw-disc-art) center/100% 100% no-repeat;border:0}
.realwave-shell .rw-record{transform:rotate(0deg)}
.realwave-shell .rw-record:after,.realwave-shell .rw-mini-record:after{content:none}
.realwave-shell .rw-record .rw-record-label{width:37.5%;height:37.5%;background:transparent;font-size:0}
.realwave-shell .rw-record-label img[src^="data:image/svg+xml"],.realwave-shell .rw-record-label .rw-placeholder-art,.realwave-shell .rw-record-label>span{visibility:hidden}
.realwave-shell .rw-record-label img{display:block}
.rw-add-suggestion{display:inline-flex;align-items:center;justify-content:center;flex:0 0 32px;padding:0;line-height:0;vertical-align:middle}
.rw-add-suggestion .rw-add-icon{display:block;width:18px;height:18px;flex:0 0 18px;margin:0;pointer-events:none}
`;}
module.exports={logo,disc,action,styles};
