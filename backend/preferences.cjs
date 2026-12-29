'use strict';
const {randomUUID}=require('node:crypto'),{parse,json}=require('./database.cjs');
function migrate(db){db.db.exec('CREATE TABLE IF NOT EXISTS taste_preferences(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,payload TEXT NOT NULL,at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS taste_preferences_account ON taste_preferences(account_id,at);');}
const nav=require('../lib/genre-navigation.cjs');
function read(db,accountId){
 const exists=db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='taste_preferences'");
 const row=exists&&db.get('SELECT rowid revision,payload FROM taste_preferences WHERE account_id=? ORDER BY rowid DESC LIMIT 1',accountId);
 const value=parse(row?.payload)||{};
 // Preserve prior revisions in storage. Broad family percentages cannot be assigned to specific styles.
 const mix=value.mixVersion===2&&nav.validMix(value.mix)?value.mix:undefined;
 return {referenceArtistIds:[...new Set(value.referenceArtistIds||[])].slice(0,5),mix,revision:row?.revision||0};
}
function current(db,accountId,revision){
 if(!db.get('SELECT id FROM accounts WHERE id=?',accountId))throw Error('Conta não encontrada.');
 const prior=read(db,accountId);
 if(revision!==prior.revision)throw Error('As preferências mudaram. Reabra as configurações antes de salvar.');
 return prior;
}
function record(db,accountId,referenceArtistIds,mix){
 db.run('INSERT INTO taste_preferences VALUES(?,?,?,?)',randomUUID(),accountId,json({referenceArtistIds,mix,mixVersion:2}),Date.now());
 return read(db,accountId);
}
function save(db,accountId,value,providers){
 const prior=current(db,accountId,value.revision);
 const ids=value.referenceArtistIds||[],references=value.references||[];
 if(!Array.isArray(ids)||!Array.isArray(references)||ids.length+references.length>5)throw Error('Escolha até cinco artistas de referência.');
 const {nativeId}=require('./identity.cjs');
 const existing=ids.map(id=>typeof id==='string'&&db.get('SELECT * FROM artists WHERE id=? OR spotify_id=?',id,id));
 if(existing.some(a=>!a)||references.some(a=>!nativeId(a?.spotify_id||a?.id)||typeof a.name!=='string'||!a.name.trim()))throw Error('Artista de referência inválido.');
 const keys=[...existing.map(a=>a.spotify_id||a.id),...references.map(a=>a.spotify_id||a.id)];
 if(new Set(keys).size!==keys.length)throw Error('Escolha artistas de referência diferentes.');
 const artists=[...existing,...references.map(a=>db.ensureArtist({id:a.spotify_id||a.id,name:a.name,images:a.images}))];
 const saved=record(db,accountId,artists.map(a=>a.id),prior.mix);
 for(const a of artists)providers?.queueArtist(a,1);
 return saved;
}
function settings(db,accountId){
 const value=read(db,accountId);
 return {...value,references:value.referenceArtistIds.map(id=>db.get('SELECT id,spotify_id,name,image FROM artists WHERE id=?',id)).filter(Boolean)};
}
function saveMix(db,accountId,rows,revision){
 const prior=current(db,accountId,revision);
 const {mixOptions}=require('./taste.cjs').listeningMix(db,accountId,prior);
 if(!nav.validMix(rows,mixOptions))throw Error('Escolha cinco subgêneros diferentes da sua escuta com um total de 100%.');
 return record(db,accountId,prior.referenceArtistIds,rows.map(({name,percent})=>({name,percent})));
}
function view(db,accountId){
 const prefs=settings(db,accountId);
 return {...prefs,...require('./taste.cjs').listeningMix(db,accountId,prefs)};
}
module.exports={view,saveMix,migrate,read,save,settings};
