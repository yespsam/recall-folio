// Matching only chooses excerpts. Every displayed recollection comes from the archive.
const topics = [
  [/为什么|为何|怎么会|出于什么|原因|缘故/g, '原因'],
  [/离开家乡|离开老家|离乡|离开故乡|离家/g, '离乡'],
  [/外婆|姥姥/g, '外婆'],
  [/小时候|儿时|童年/g, '童年'],
  [/第一回|头一回/g, '第一次'],
];
const filler = /请问|你还记得|还记得|告诉我|能不能|是什么|的是|那时候|当时|我|你|的|了|呢|吗|[？?，。！、\s]/gu;

function normalize(text) {
  let value = text.toLowerCase().normalize('NFKC');
  for (const [pattern, replacement] of topics) value = value.replace(pattern, replacement);
  return value.replace(filler, '');
}

function terms(text) {
  const result = new Set();
  for (const token of normalize(text).match(/[\p{Script=Han}]+|[a-z0-9]+/gu) || []) {
    if (/^[a-z0-9]+$/.test(token)) result.add(token);
    else for (let i = 0; i + 1 < token.length; i++) result.add(token.slice(i, i + 2));
  }
  return result;
}

function overlap(needle, haystack) {
  let hits = 0;
  for (const term of needle) if (haystack.has(term)) hits++;
  return hits;
}

export function recall(question, records) {
  const reason = /为什么|为何|原因|怎么会|缘故|出于什么/.test(question);
  const query = terms(normalize(question).replaceAll('原因', ''));
  if (!query.size) return null;
  let best = null;
  let corrected = null;
  for (const record of records) {
    const revisions = [...record.revisions].reverse();
    const exact = revisions.find(rev => rev.question && normalize(rev.question) === normalize(question));
    if (exact && (!corrected || exact.at > corrected.time)) {
      corrected = { id: record.id, kind: '修订原文', text: exact.text, time: exact.at };
    }
    const titleHits = overlap(query, terms(record.title));
    const passages = [
      ...revisions.map(r => ({ text: r.text, kind: '修订原文', time: r.at, prompt: r.question })),
      ...record.body.split(/(?<=[。！？.!?])|\n/u).map(text => ({
        text: text.trim(), kind: '讲述原文', time: record.created, prompt: '',
      })),
    ];
    for (const passage of passages) {
      if (!passage.text) continue;
      const source = terms(record.title + '。' + passage.text + '。' + passage.prompt);
      const hits = overlap(query, source);
      if (!hits || hits / query.size < 0.35) continue;
      const passageHits = overlap(query, terms(passage.text + '。' + passage.prompt));
      const reasonCue = /因为|为了|想要|我想|我最想|缘故|原因|出于/.test(passage.text);
      const score = 2 * hits + titleHits + passageHits + (reason && reasonCue ? 4 : 0);
      if (!best || score > best.score)
        best = { id: record.id, kind: passage.kind, text: passage.text, time: passage.time, score };
    }
  }
  return corrected || best;
}

export function familyText(records) {
  return records.filter(record => record.share).map(record => {
    const lines = [record.title, record.when, '讲述原文', record.body || '仅有录音，此导出为文字版。'];
    for (const rev of record.revisions) {
      lines.push('', '本人修订 · ' + rev.at.slice(0, 10));
      if (rev.question) lines.push(rev.question);
      lines.push(rev.text);
    }
    return lines.filter(line => line !== undefined).join('\n');
  }).join('\n\n────────────\n\n');
}

export const examples = [
  {
    id: 'demo-train', title: '第一次离开家乡', when: '2009 年 · 夏天',
    body: '毕业那年的夏天，我第一次离开家乡。我想出去看看，想知道在一个谁也不认识我的地方，我能过上什么样的日子。妈妈在站台塞给我两个橘子。',
    created: '2026-01-03T10:00:00Z', revisions: [], share: false,
  },
  {
    id: 'demo-radio', title: '外婆的小收音机', when: '童年 · 雨天',
    body: '外婆总把小收音机放在窗台。小时候下雨，我俩一边剥豆子一边听戏。如今我连戏名都记不起来，只记得她会跟着哼最后一句。',
    created: '2026-01-02T10:00:00Z', revisions: [], share: false,
  },
  {
    id: 'demo-soup', title: '写在纸背面的汤谱', when: '搬家后的第一个冬天',
    body: '搬家后的第一个冬天，我把爸爸讲的番茄汤做法写在一张旧车票背面。汤煮得偏酸，我还是喝了两碗。',
    created: '2026-01-01T10:00:00Z', revisions: [], share: false,
  },
];
