// App-owned values live in a separate database from disposable HTTP responses.
let openingStorage;
function storageDatabase() {
    if (openingStorage) return openingStorage;
    openingStorage = new Promise((resolve,reject)=>{
        const request=indexedDB.open('plugin-pwa:data:v1:'+base.href,1);
        let abandoned=false;
        request.onupgradeneeded=()=>request.result.createObjectStore('values');
        request.onblocked=()=>{
            abandoned=true;
            reject(Error('Another window is blocking local data access.'));
        };
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
            const db=request.result;
            if (abandoned) { db.close(); return; }
            db.onversionchange=()=>{ db.close(); openingStorage=null; };
            db.onclose=()=>{ openingStorage=null; };
            resolve(db);
        };
    }).catch(error=>{openingStorage=null; throw error;});
    return openingStorage;
}
async function dataOperation(action,key,value,options={}) {
    if (!['keys','clear','probe'].includes(action) &&
        (typeof key!=='string' || !key.length || key.length>512)) throw TypeError('Expected a key of 1 to 512 characters.');
    const ttl=options.ttl;
    if (ttl!==undefined && (!Number.isSafeInteger(ttl) || ttl<=0 || ttl>Number.MAX_SAFE_INTEGER-Date.now()))
        throw RangeError('Use a positive TTL in milliseconds.');
    // Snapshot on invocation, even if the database still needs to open.
    if (action==='set' && typeof structuredClone==='function') value=structuredClone(value);
    const db=await storageDatabase();
    return new Promise((resolve,reject)=>{
        const tx=db.transaction('values',action==='probe'?'readonly':'readwrite');
        const table=tx.objectStore('values');
        let result;
        tx.oncomplete=()=>resolve(result);
        tx.onabort=()=>reject(tx.error || Error('Local data transaction aborted.'));
        const now=Date.now();
        if (action==='probe') { table.count(); return; }
        if (action==='clear') { table.clear(); return; }
        if (action==='delete') { table.delete(key); return; }
        if (action==='set') {
            table.put({value,expires:ttl ? now+ttl : 0},key);
            return;
        }
        const live=row=>row && (!row.expires || row.expires>now);
        if (action==='keys') {
            result=[];
            const cursor=table.openCursor();
            cursor.onsuccess=()=>{
                const item=cursor.result;
                if (!item) return;
                if (live(item.value)) result.push(item.key);
                else item.delete();
                item.continue();
            };
            return;
        }
        // Check expiry and delete in the same transaction to protect concurrent writes.
        const read=table.get(key);
        read.onsuccess=()=>{
            const row=read.result;
            const found=!!live(row);
            if (row && !found) table.delete(key);
            result=action==='has' ? found : (found ? row.value : value);
        };
    });
}
const storageAPI=Object.freeze({
    get:(key,fallback)=>dataOperation('get',key,fallback),
    has:key=>dataOperation('has',key),
    set:(key,value,options)=>dataOperation('set',key,value,options),
    delete:key=>dataOperation('delete',key),
    keys:()=>dataOperation('keys'),
    clear:()=>dataOperation('clear')
});
