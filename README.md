# Top-10 Word Frequency Sprint — packed-key byte scan

![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)
![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/shincanx/wordfreq-sprint-e3-va8pd8/rank.svg)
![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/shincanx/wordfreq-sprint-e3-va8pd8/reward.svg)

Entry for the [make.fun bounty](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636): list the ten most frequent lowercase ASCII words in the input, ordered by count descending and then word ascending, using as little CPU as possible.

## Design

`main.ts` is plain JavaScript using only the Node standard library. It scans the input buffer once, byte by byte, and never allocates a string per word while counting:

- **1–2 letters** go into a flat 702-entry direct-count array.
- **3–6 letters** are packed exactly at 5 bits per letter and left-aligned, so numeric comparison of packed keys is lexicographic comparison of the words. They are counted in an open-addressing table backed by an `Int32Array`.
- **7+ letters** are hashed (rolling packed code mixed with length and the first bytes) into a second typed-array table that stores the offset of the first occurrence. Every hash hit is verified byte-for-byte against that occurrence — natively via `Buffer.compare` for long words — so distinct words can never be merged by a collision, including the crafted equal-hash pairs and 3,000-letter words in the hidden tests.
- Both tables track their occupied slots, so selecting the top 10 costs time proportional to the distinct-word count, not the table size. Tied short candidates are rejected by packed-key comparison; strings are decoded only for words entering the top 10.
- Table capacities scale with input size and grow by rehashing above 70% load, keeping many-distinct inputs fast without oversizing small ones.

Locally (in-process, warmed) this counts the 1.37 MB practice input in about 11 ms, versus about 59 ms for a latin1-split + `Map` reference and about 43 ms for a numeric-key `Map` variant measured on the same machine; it also wins on synthetic many-distinct, all-tied, short-word and long-word workloads shaped like the hidden tests.

## Running

The program reads the single file in `/input` (or `$MAKEFUN_INPUT_DIR`) and writes the answer to `/output/<id>.out` (or `$MAKEFUN_OUTPUT_DIR/<id>.out`):

```sh
node main.ts
```
