import assert from "node:assert/strict"
import {test} from "node:test"
import {audioShape, readTags, toCamelot} from "../../assets/js/a2n/tags.js"

const bytes = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)))
const be = n => {const b = Buffer.alloc(4); b.writeUInt32BE(n); return b}
const le = n => be(n).reverse()
const sync = n => [n >> 21, (n >> 14) & 127, (n >> 7) & 127, n & 127]
const jpg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64")

function id3(version = 3) {
  const frame = (key, data) => bytes(key, version === 4 ? sync(data.length) : be(data.length), [0, 0], data)
  const picture = (type, image) => frame("APIC", bytes([0], "image/jpeg", [0, type, 0], image))
  const data = bytes(frame("TIT2", bytes([1, 0xfe, 0xff, 0, 68, 0, 74])),
    frame("TPE1", bytes([3], "Nicolò")), frame("TKEY", bytes([0], "Am")),
    frame("TBPM", bytes([0], "128")), picture(4, [1, 2]), picture(3, jpg))
  return bytes("ID3", [version, 0, 0], sync(data.length), data)
}

function chunk(name, data, size) {
  return bytes(name, size(data.length), data, data.length % 2 ? [0] : [])
}
const wav = (...chunks) => new Blob(["RIFF", le(4 + bytes(...chunks).length), "WAVE", ...chunks])
const aiff = (...chunks) => new Blob(["FORM", be(4 + bytes(...chunks).length), "AIFF", ...chunks])
const block = (type, data) => bytes([type], be(data.length).subarray(1), data)

async function checkTrack(file) {
  // Intercetta i byte passati al decodificatore senza dipendere da un canvas in Node.
  let cover
  globalThis.createImageBitmap = async blob => { cover = Buffer.from(await blob.arrayBuffer()); throw new Error("no canvas") }
  try {
    const tags = await readTags(file)
    assert.equal(tags.title, "DJ")
    assert.equal(tags.artist, "Nicolò")
    assert.equal(tags.bpm, 128)
    assert.equal(tags.key, "8A")
    assert.deepEqual(cover, jpg)
    assert.equal(tags.coverBad, true)
  } finally {delete globalThis.createImageBitmap}
}

test("MP3 ID3v2.3 e 2.4, UTF-16BE, copertina anteriore preferita", async () => {
  for (const v of [3, 4]) await checkTrack(new Blob([id3(v)]))
})
test("WAV e AIFF saltano l'audio, il padding e leggono ID3 anche in coda", async () => {
  await checkTrack(wav(chunk("data", [1, 2, 3], le), chunk("id3 ", id3(), le)))
  await checkTrack(aiff(chunk("SSND", [1, 2, 3], be), chunk("ID3 ", id3(4), be)))
})
test("WAV INFO e AIFF NAME/AUTH senza ID3", async () => {
  const info = bytes("INFO", chunk("INAM", bytes("Remix", [0]), le), chunk("IART", bytes("Duo", [0]), le))
  const riff = await readTags(wav(chunk("LIST", info, le)))
  const iff = await readTags(aiff(chunk("NAME", "Remix", be), chunk("AUTH", "Duo", be)))
  for (const tags of [riff, iff]) {
    assert.equal(tags.title, "Remix")
    assert.equal(tags.artist, "Duo")
    assert.equal(tags.coverBad, undefined)
  }
})
test("FLAC Vorbis comments e PICTURE", async () => {
  const entries = ["TITLE=DJ", "artist=Nicolò", "BPM=128.1", "INITIALKEY=A minor"]
  const comments = bytes(le(0), le(entries.length), ...entries.map(s => bytes(le(Buffer.byteLength(s)), s)))
  const pic = bytes(be(3), be(10), "image/jpeg", be(0), be(1), be(1), be(24), be(0), be(jpg.length), jpg)
  await checkTrack(new Blob(["fLaC", block(0, Buffer.alloc(34)), block(4, comments), block(128 + 6, pic)]))
})

const atom = (name, ...parts) => {
  const body = bytes(...parts)
  return bytes(be(body.length + 8), Buffer.from(name, "latin1"), body)
}
const item = (name, value, type = 1) => atom(name, atom("data", be(type), be(0), value))
const m4a = (...items) => new Blob([atom("ftyp", "M4A ", be(0)), atom("mdat", Buffer.alloc(8192)),
  atom("moov", atom("udta", atom("meta", be(0), atom("ilst", ...items))))])

test("M4A iTunes legge i dati senza scaricare mdat e riconosce le chiavi libere", async () => {
  const initialKey = atom("----", atom("mean", be(0), "com.apple.iTunes"),
    atom("name", be(0), "initialkey"), atom("data", be(1), be(0), "Am"))
  const file = m4a(item("©nam", "DJ"), item("aART", "Album"), item("©ART", "Nicolò"),
    item("tmpo", [0, 128], 21), initialKey, item("covr", jpg, 13))
  const reads = []
  await checkTrack({size: file.size, slice(start, end) {
    reads.push(end - start)
    return file.slice(start, end)
  }})
  assert.ok(Math.max(...reads) < 1024)
})

test("M4A a dimensione estesa e atomo troncato non compromettono gli altri tag", async () => {
  const data = atom("meta", be(0), atom("ilst", item("©gen", "House"), item("aART", "Duo"),
    item("©nam", "Brano"), be(0xffffffff), "covr"))
  const file = new Blob([atom("ftyp", "M4A ", be(0)), be(1), "moov", be(0), be(16 + data.length), data])
  const tags = await readTags(file)
  assert.equal(tags.title, "Brano")
  assert.equal(tags.artist, "Duo")
  assert.equal(tags.genre, "House")
  assert.equal(tags.cover, undefined)
})

test("tag troncati e tonalità non valide restano vuoti", async () => {
  assert.equal((await readTags(new Blob(["RIFF", le(4), "AVI "]))).ok, false)
  assert.equal((await readTags(new Blob(["FORM", be(4), "ILBM"]))).ok, false)
  assert.equal((await readTags(new Blob(["fLaC", block(134, be(3))]))).coverBad, true)
  assert.equal((await readTags(new Blob([id3().subarray(0, 14)]))).title, undefined)
  assert.equal(toCamelot("13B"), "")
  assert.equal(toCamelot("unknown"), "")
  assert.equal(toCamelot("A Minor"), "8A")
})

test("durata dei file PCM anche senza la decodifica audio del browser", async () => {
  const comm = bytes([0, 2], be(88200), [0, 16, 0x40, 0x0e, 0xac, 0x44], Buffer.alloc(6))
  const fmt = bytes([1, 0, 1, 0], le(8000), le(8000), [1, 0, 8, 0])
  assert.equal((await readTags(aiff(chunk("COMM", comm, be)))).duration, 2)
  assert.equal((await readTags(wav(chunk("fmt ", fmt, le), chunk("data", Buffer.alloc(16000), le)))).duration, 2)
})

test("la coda decodifica un solo brano alla volta ed esclude file grandi e annullati", async () => {
  let reading = 0, max = 0, total = 0
  const small = {size: 128, async arrayBuffer() {
    total++
    max = Math.max(max, ++reading)
    await Promise.resolve()
    reading--
    return new ArrayBuffer(128)
  }}
  await Promise.all([audioShape(small), audioShape(small), audioShape(small, {active: () => false}),
    audioShape({...small, size: 128 * 1024 * 1024})])
  assert.equal(max, 1)
  assert.equal(total, 2)
})
