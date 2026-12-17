// Top-10 word frequency, least CPU (Node standard library only).
//
// One pass over the raw input bytes; words are never materialised as
// strings while counting.
//   * 1-2 letters: counted directly in a flat 702-entry array.
//   * 3-6 letters: packed exactly into 5 bits per letter and shifted
//     left so that comparing packed keys compares the words
//     lexicographically; counted in a typed-array hash table.
//   * 7+ letters: hashed from the rolling packed code plus length and
//     first bytes into a second typed-array table that remembers where
//     the word first occurred; a hash hit is always confirmed against
//     those bytes, so collisions cannot merge different words.
// Both tables remember their occupied slots, making the final top-10
// selection linear in distinct words, and short keys are decoded only
// when a word actually reaches the top 10.
const fs = require('fs');

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const fileName = fs.readdirSync(inputDir)[0];
const data = fs.readFileSync(inputDir + '/' + fileName);
const size = data.length;

const capacityFor = (bytes, per) => {
  let cap = 4096;
  while (cap * per < bytes) cap *= 2;
  return cap;
};

const shortCounts = new Int32Array(702);
// Left-alignment shift per word length (3..6) for packed keys.
const KEY_SHIFT = [0, 0, 0, 15, 10, 5, 0];

let capShort = Math.min(131072, capacityFor(size, 10));
let maskShort = capShort - 1;
let shiftShort = 32 - Math.log2(capShort);
let tableShort = new Int32Array(capShort * 2);
let usedShort = new Int32Array(capShort);
let usedShortCount = 0;

let capLong = Math.min(65536, capacityFor(size, 20));
let maskLong = capLong - 1;
let shiftLong = 32 - Math.log2(capLong);
let tableLong = new Int32Array(capLong * 4);
let usedLong = new Int32Array(capLong);
let usedLongCount = 0;

let pos = 0;
while (pos < size) {
  if (data[pos] < 97) { pos++; continue; }
  const start = pos;
  let packed = 0;
  let byte;
  while (pos < size && (byte = data[pos]) > 96) {
    packed = (packed << 5) | (byte - 96);
    pos++;
  }
  const length = pos - start;

  if (length <= 2) {
    shortCounts[length === 1 ? packed - 1
      : 26 + ((packed >> 5) - 1) * 26 + ((packed & 31) - 1)]++;
    continue;
  }

  if (length <= 6) {
    const key = packed << KEY_SHIFT[length];
    let slot = Math.imul(key, 2654435761) >>> shiftShort;
    for (;;) {
      const at = slot * 2;
      const found = tableShort[at];
      if (found === key) { tableShort[at + 1]++; break; }
      if (found === 0) {
        tableShort[at] = key;
        tableShort[at + 1] = 1;
        usedShort[usedShortCount++] = slot;
        if (usedShortCount * 10 > capShort * 7) {
          const oldTable = tableShort, oldUsed = usedShort, oldCount = usedShortCount;
          capShort *= 2; maskShort = capShort - 1; shiftShort--;
          tableShort = new Int32Array(capShort * 2);
          usedShort = new Int32Array(capShort);
          usedShortCount = 0;
          for (let j = 0; j < oldCount; j++) {
            const from = oldUsed[j] * 2, k = oldTable[from];
            let s = Math.imul(k, 2654435761) >>> shiftShort;
            while (tableShort[s * 2] !== 0) s = (s + 1) & maskShort;
            tableShort[s * 2] = k;
            tableShort[s * 2 + 1] = oldTable[from + 1];
            usedShort[usedShortCount++] = s;
          }
        }
        break;
      }
      slot = (slot + 1) & maskShort;
    }
    continue;
  }

  const hash = Math.imul(
    packed ^ (length * 0x9e3779b1) ^ (data[start] << 8) ^ data[start + 1],
    2654435761);
  let slot = hash >>> shiftLong;
  for (;;) {
    const at = slot * 4;
    if (tableLong[at + 3] === 0) {
      tableLong[at] = hash;
      tableLong[at + 1] = start;
      tableLong[at + 2] = length;
      tableLong[at + 3] = 1;
      usedLong[usedLongCount++] = slot;
      if (usedLongCount * 10 > capLong * 7) {
        const oldTable = tableLong, oldUsed = usedLong, oldCount = usedLongCount;
        capLong *= 2; maskLong = capLong - 1; shiftLong--;
        tableLong = new Int32Array(capLong * 4);
        usedLong = new Int32Array(capLong);
        usedLongCount = 0;
        for (let j = 0; j < oldCount; j++) {
          const from = oldUsed[j] * 4, hv = oldTable[from];
          let s = hv >>> shiftLong;
          while (tableLong[s * 4 + 3] !== 0) s = (s + 1) & maskLong;
          tableLong[s * 4] = hv;
          tableLong[s * 4 + 1] = oldTable[from + 1];
          tableLong[s * 4 + 2] = oldTable[from + 2];
          tableLong[s * 4 + 3] = oldTable[from + 3];
          usedLong[usedLongCount++] = s;
        }
      }
      break;
    }
    if (tableLong[at] === hash && tableLong[at + 2] === length) {
      const firstAt = tableLong[at + 1];
      let same;
      if (length > 20) {
        same = data.compare(data, start, start + length, firstAt, firstAt + length) === 0;
      } else {
        same = true;
        for (let j = 0; j < length; j++) {
          if (data[firstAt + j] !== data[start + j]) { same = false; break; }
        }
      }
      if (same) { tableLong[at + 3]++; break; }
    }
    slot = (slot + 1) & maskLong;
  }
}

// Selection: best[] stays sorted by count descending, word ascending.
// bestKey is the packed key for short words, -1 for long words, letting
// tied short candidates be rejected numerically without decoding.
const bestWord = [], bestCount = [], bestKey = [];

function offer(word, count, key) {
  let p = bestCount.length < 10 ? bestCount.length : 9;
  while (p > 0 && (bestCount[p - 1] < count ||
      (bestCount[p - 1] === count && bestWord[p - 1] > word))) p--;
  bestWord.splice(p, 0, word);
  bestCount.splice(p, 0, count);
  bestKey.splice(p, 0, key);
  if (bestWord.length > 10) {
    bestWord.length = 10; bestCount.length = 10; bestKey.length = 10;
  }
}

function unpack(key) {
  let word = '';
  for (let s = 25; s >= 0; s -= 5) {
    const v = (key >> s) & 31;
    if (v) word += String.fromCharCode(96 + v);
  }
  return word;
}

// True when the packed key's word sorts before the given string.
function keySortsBefore(key, word) {
  for (let s = 25, j = 0; s >= 0; s -= 5, j++) {
    const v = (key >> s) & 31;
    if (v === 0) return j < word.length;
    if (j >= word.length) return false;
    const diff = 96 + v - word.charCodeAt(j);
    if (diff !== 0) return diff < 0;
  }
  return word.length > 6;
}

function tiedOutShort(key, count) {
  return bestCount.length === 10 && (count < bestCount[9] ||
    (count === bestCount[9] && (bestKey[9] >= 0
      ? key >= bestKey[9]
      : !keySortsBefore(key, bestWord[9]))));
}

for (let idx = 0; idx < 702; idx++) {
  const count = shortCounts[idx];
  if (!count) continue;
  const key = idx < 26 ? (idx + 1) << 25
    : (((idx - 26) / 26 | 0) + 1) << 25 | (((idx - 26) % 26) + 1) << 20;
  if (!tiedOutShort(key, count)) offer(unpack(key), count, key);
}
for (let j = 0; j < usedShortCount; j++) {
  const at = usedShort[j] * 2;
  const key = tableShort[at], count = tableShort[at + 1];
  if (!tiedOutShort(key, count)) offer(unpack(key), count, key);
}
for (let j = 0; j < usedLongCount; j++) {
  const at = usedLong[j] * 4;
  const count = tableLong[at + 3];
  if (bestCount.length === 10 && count < bestCount[9]) continue;
  if (bestCount.length === 10 && count === bestCount[9]) {
    const firstAt = tableLong[at + 1], length = tableLong[at + 2];
    const tenth = bestWord[9];
    let before = null;
    const shared = length < tenth.length ? length : tenth.length;
    for (let q = 0; q < shared; q++) {
      const diff = data[firstAt + q] - tenth.charCodeAt(q);
      if (diff !== 0) { before = diff < 0; break; }
    }
    if (before === null) before = length < tenth.length;
    if (!before) continue;
  }
  offer(data.toString('latin1', tableLong[at + 1], tableLong[at + 1] + tableLong[at + 2]),
    count, -1);
}

let answer = '';
for (let j = 0; j < bestWord.length; j++) {
  answer += bestWord[j] + ' ' + bestCount[j] + '\n';
}
fs.writeFileSync(outputDir + '/' + fileName.replace(/\.in$/, '.out'), answer);
