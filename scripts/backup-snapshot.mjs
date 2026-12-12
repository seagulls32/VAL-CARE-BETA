// Uses an injected, authorised Firestore REST reader. No credentials in source.
export const collections = Object.freeze(['beta','users','displayNames','pilotAccess','sharedCare','marSchedules','marOutcomes','marCorrections']);
export async function collectSnapshot(readPage, readTime) {
  if (typeof readPage !== 'function' || typeof readTime !== 'string' || !Number.isFinite(Date.parse(readTime))) throw new Error('A reader and consistent snapshot time are required');
  const records = {};
  for (const name of collections) {
    const documents = [], ids = new Set(), tokens = new Set();
    let pageToken;
    do {
      const page = await readPage({collection:name,readTime,pageToken});
      if (!page || !Array.isArray(page.documents ?? [])) throw new Error('Invalid snapshot response');
      for (const document of page.documents ?? []) {
        const path = document.name?.split('/documents/')[1];
        if (!path || path.split('/').length !== 2 || !path.startsWith(name+'/') || ids.has(path)) throw new Error('Invalid or duplicate document');
        if (!document.fields || typeof document.fields !== 'object') throw new Error('Missing typed fields');
        ids.add(path);
        documents.push({path,fields:document.fields,createTime:document.createTime,updateTime:document.updateTime});
      }
      pageToken = page.nextPageToken;
      if (pageToken && tokens.has(pageToken)) throw new Error('Repeated page token');
      if (pageToken) tokens.add(pageToken);
    } while(pageToken);
    records[name] = documents;
  }
  return {version:1,readTime,collections:records};
}
