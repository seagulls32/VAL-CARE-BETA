// Uses an injected, authorised Firestore REST reader. No credentials in source.
export const legacyCollections = Object.freeze(['beta','users','displayNames','pilotAccess','sharedCare','handoverReads','handoverResolutions','marSchedules','marOutcomes','marCorrections','marReviews','marChanges','marDiscontinuations','prnPrescriptions','prnStops','prnGuards','prnEvents','prnEffects']);
export const collections=Object.freeze([...legacyCollections,'access','inviteRequests','inviteReceipts','activationRequests']);
export async function collectSnapshot(readPage, readTime) {
  if (typeof readPage !== 'function' || typeof readTime !== 'string' || !Number.isFinite(Date.parse(readTime))) throw new Error('A reader and consistent snapshot time are required');
  const records = {};
  const paths = [...collections];
  for (const name of paths) {
    const documents = [], ids = new Set(), tokens = new Set();
    let pageToken;
    do {
      const page = await readPage({collection:name,readTime,pageToken});
      if (!page || typeof page!=='object' || Array.isArray(page) ||
          Object.keys(page).some(key=>!['documents','nextPageToken'].includes(key)) ||
          ('documents' in page && !Array.isArray(page.documents)) ||
          ('nextPageToken' in page && typeof page.nextPageToken!=='string')) throw new Error('Invalid snapshot response');
      for (const document of page.documents ?? []) {
        const path = document.name?.split('/documents/')[1];
        if (!path || path.split('/').length !== name.split('/').length+1 || !path.startsWith(name+'/') || ids.has(path)) throw new Error('Invalid or duplicate document');
        if (!document.fields || typeof document.fields !== 'object') throw new Error('Missing typed fields');
        ids.add(path);
        if (name==='marChanges'||name==='prnPrescriptions') paths.push(path+'/history');
        documents.push({path,fields:document.fields,createTime:document.createTime,updateTime:document.updateTime});
      }
      pageToken = page.nextPageToken;
      if (pageToken && tokens.has(pageToken)) throw new Error('Repeated page token');
      if (pageToken) tokens.add(pageToken);
    } while(pageToken);
    records[name] = documents;
  }
  return {version:3,readTime,collections:records};
}
