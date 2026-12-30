'use strict';
const {parse}=require('./database.cjs'),curation=require('./curation.cjs');
function weekly(db,account,value){const batch='weekly-listening:'+(value.edition??value.weekStart);for(const [key,type,section] of [['discographies','artist','weeklyDiscographies'],['albums','album','weeklyAlbums'],['genres','genre','weeklyGenres']])curation.remember(db,account,batch,section,value[key]||[],type,value.createdAt);return value;}
const checked=new Map();
function backfill(db,account){const key=[db.get('SELECT MAX(rowid) n FROM curator_publications WHERE account_id=?',account)?.n,db.get('SELECT MAX(rowid) n FROM curator_daily_editions WHERE account_id=?',account)?.n,db.get('SELECT MAX(rowid) n FROM discovery_frozen WHERE account_id=?',account)?.n].join(':');if(checked.get(account)===key)return;
 for(const row of db.all('SELECT * FROM curator_publications WHERE account_id=?',account)){const f=parse(row.payload);if(f)curation.rememberFeed(db,{...f,accountId:account});}
 for(const row of db.all('SELECT * FROM curator_daily_editions WHERE account_id=?',account)){const f=parse(row.payload);if(f?.items)curation.remember(db,account,'daily:'+row.day,'daily',f.items,'album',row.created_at);}
 for(const row of db.all("SELECT payload FROM discovery_frozen WHERE account_id=? AND section='weekly-listening-v1'",account)){const value=parse(row.payload);if(value)weekly(db,account,value);}
 checked.set(account,key);
}
module.exports={weekly,backfill};
