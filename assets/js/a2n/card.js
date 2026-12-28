// La card del brano sul telefono (inside.js la apre e la chiude).
//
// Il foglio sale dal basso e la pagina dietro arretra. Dentro, i brani stanno in fila: quello in ascolto, e ai lati il prima e il
// dopo. Ognuno ha la copertina intera, che sotto prosegue sfocata e scende nella sua tinta, poi titolo, onda e chi viene dopo. I
// cinque comandi restano fermi sotto la fila.
//
// Un dito, tre direzioni: sull'onda si viaggia nel brano e tutto il resto si spegne, di lato si cambia brano, in giù si chiude.
// Si muove solo con transform e opacity, e parte sempre da ciò che si vede in quel momento: si può cambiare idea a metà.
import {$, $$, coverUrl, esc, fmt, RM, still, titleHtml, typeLine, use} from "./ui"
import * as Player from "./player"
import {longWave, longWidth, secondsAt} from "./wave"
import {findTint, stage, tintOf} from "./tint"
import {mixSheet, thenHtml} from "./mixes"
import {drag, trail} from "./touch"

const SHEET = "cubic-bezier(.32,.72,0,1)", DIM = .5, GAP = 8
const SHELL = `<div class="reel"></div>
  <button class="round" data-leave aria-label="Chiudi">${use("down")}</button>
  <div class="cmds fades"><button data-npset aria-label="In set" aria-pressed="false">${use("pin", "o")}${use("pin-on", "f")}</button><button data-step="-1" aria-label="Precedente">${use("prev")}</button><button data-toggle></button><button data-step="1" aria-label="Successivo">${use("next")}</button><button data-npcrate aria-label="Serata" aria-haspopup="menu" aria-expanded="false">${use("crate")}</button></div>`

// La pagina dietro la card: `p` va da 0, ferma al suo posto, a 1, arretrata
const pose = p => ({transform: `translateY(${6 * p}px) scale(${1 - .06 * p})`, borderRadius: `${28 * p}px`})
export function recede(p) {
  const app = $("#app"), on = p !== null; if (!app) return
  Object.assign(app.style, on ? {...pose(p), overflow: "hidden"} : {transform: "", borderRadius: "", overflow: ""})
  document.documentElement.classList.toggle("behind", on)
}

// Una molla da `from` a 0, che parte alla velocità del dito: la si calcola tutta prima e la esegue la scheda grafica
function spring(el, from, speed, write, k, c) {
  const frames = [{transform: write(from)}]
  for (let x = from, v = speed; (Math.abs(x) > .3 || Math.abs(v) > 4) && frames.length < 120;) {
    for (let i = 0; i < 8; i++) { v += (-k * x - c * v) / 480; x += v / 480 }
    frames.push({transform: write(x)})
  }
  frames.push({transform: write(0)}); el.style.transform = write(0)
  return el.animate(frames, {duration: (frames.length - 1) * 1000 / 60})
}
// La foto che prosegue sotto la copertina: la sua parte bassa, specchiata e molto sfocata. Si disegna una volta, piccola, rimpicciolendo e
// ingrandendo a metà e a doppio. Così a ogni fotogramma non c'è niente da sfocare.
const echoes = new Map()
async function echo(t) {
  const src = t.thumb || t.cover || "/images/duo.jpg"
  if (!echoes.has(src)) {
    const img = new Image(); img.src = src; await img.decode()
    // Un punto della tela vale circa 8 dello schermo. In alto resta un bordo vuoto: lì la luce nasce, sotto la copertina
    const W = 80, H = 60, top = 10, side = Math.min(img.naturalWidth, img.naturalHeight), draw = (w, h, from, x = 0, y = 0, dw = w, dh = h) => {
      const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = w; c.height = h; g.imageSmoothingQuality = "high"
      if (from === img) { g.translate(0, y + dh); g.scale(1, -1); g.drawImage(img, (img.naturalWidth - side) / 2, img.naturalHeight - side * .625, side, side * .625, x, 0, dw, dh) } else g.drawImage(from, 0, 0, w, h)
      return c
    }
    let c = draw(W, H, img, 0, top, W, H - top)
    for (const k of [2, 4, 8, 4, 2, 1]) c = draw(W / k, Math.round(H / k), c)
    echoes.set(src, `url(${c.toDataURL()})`)
    if (echoes.size > 60) echoes.delete(echoes.keys().next().value)
  }
  return echoes.get(src)
}
const shift = (el, axis) => new DOMMatrix(getComputedStyle(el).transform)[axis]

// `pulled`: la sta tirando su un dito dalla barra in basso, quindi non sale da sola. `shut`: la pagina dietro non si tocca più
// `calm`: senza movimento, quando il telefono è stato girato
export function card({el, dim, pulled, calm, shut, leave}) {
  el.innerHTML = SHELL
  const q = s => $(s, el), reel = q(".reel")
  let land, landed = new Promise(ok => { land = ok })

  // ---- Un brano della fila ----
  // `at` è il suo posto: la fila non si rimescola mai, si aggiunge da una parte e si toglie dall'altra
  const songs = new Map()
  let now = null, L = 0
  function song(t, at) {
    const box = document.createElement("section"), me = {t, at, box, off: [], w: 0}
    box.className = "song"; box.inert = true; box.style.setProperty("--at", at)
    box.innerHTML = `<i class="echo"></i><div class="face"></div><i class="veil"></i>
      <div class="names fades"></div><button class="ib fades" data-npmenu aria-haspopup="menu" aria-expanded="false">${use("more")}</button>
      <div class="long"><div class="played"></div><div class="coming"></div><p class="clock num fades" aria-hidden="true"><span>0:00</span><i></i></p><p class="big num" aria-hidden="true"><b>0:00</b><i></i></p></div>
      <div class="then fades"></div>`
    $(".face", box).append(still(t))
    echo(t).then(url => box.style.setProperty("--light", url), () => {})
    songs.get(at)?.box.remove(); songs.set(at, me); reel.append(box)
    write(me); tape(me); Player.loadShape(t).then(() => tape(me)); sharpen(me, t.cover)
    // Un brano vecchio non ha la tinta salvata: la si misura adesso, o la card cambierebbe colore appena entra in scena
    findTint(t).then(found => { if (found) { write(me); tape(me) } }).catch(() => {})
    return me
  }
  // Prima la miniatura, che la lista ha già scaricato: la foto c'è dal primo istante e si affina da sola
  async function sharpen(me, src) {
    const has = url => $$(".face img", me.box).some(i => i.getAttribute("src") === url)
    if (!src || has(src)) return
    const img = new Image(); img.src = src; img.alt = ""
    try { await img.decode() } catch (_) { return }
    if (src === me.t.art) await landed; else if (has(me.t.art)) return
    $(".face .cover", me.box)?.append(img)
  }

  // I testi e i colori. Si riscrive solo se qualcosa è cambiato: sotto potrebbe esserci un dito
  function write(me) {
    const {t, box} = me, n = Player.beside(t.id, 1), key = JSON.stringify([t, tintOf(t), n]); if (me.key === key) return
    me.key = key; me.colors = stage(tintOf(t), t.who)
    for (const [name, value] of Object.entries(me.colors)) box.style.setProperty(`--${name}`, value)
    box.setAttribute("aria-label", t.title)
    const facts = [t.bpm && `${t.bpm} BPM`, t.key].filter(Boolean).join(" · ")
    $(".names", box).innerHTML = `<h2 class="tt">${titleHtml(t)}</h2><p class="ar">${typeLine(t)}</p>${facts
      ? `<button class="facts num" data-npmix aria-haspopup="dialog" aria-label="${esc(facts)}: con cosa si mixa"><span>${esc(facts)}</span>${use("down")}</button>`
      : `<button class="facts" data-npedit><span>Aggiungi BPM e tonalità</span>${use("down")}</button>`}`
    $("[data-npmenu]", box).setAttribute("aria-label", `Altre azioni su ${t.title}`)
    const then = $(".then", box); then.hidden = !n; if (!n) return
    then.innerHTML = thenHtml(t, n)
  }

  // ---- L'onda ----
  const middle = () => { const dpr = devicePixelRatio || 1; return Math.floor(L / 2 * dpr) / dpr }
  function tape(me) {
    if (!me.box.isConnected || !L) return
    const line = $(".long", me.box), s = Player.shapeOf(me.t.id), dur = s?.dur || me.t.dur || 0, key = [!!s, dur, L, line.clientHeight, me.colors.accent, s?.drops.length].join()
    if (me.drawn === key) return
    me.drawn = key; me.dur = dur; me.shape = s; loose(me)
    const wave = longWave(s, dur, line.clientHeight, me.colors), mid = middle(); me.w = wave?.w || longWidth(dur)
    line.style.setProperty("--mid", `${mid}px`)
    // Finché l'onda non arriva, o se il brano non ce l'ha, resta la sua linea: lunga quanto il brano, quindi dice lo stesso dove sei
    for (const side of ["played", "coming"]) {
      const strip = wave?.[side] || Object.assign(document.createElement("div"), {className: "tape bare"})
      strip.style.width = `${me.w}px`; $("." + side, line).replaceChildren(strip)
    }
    for (const i of $$(".clock i,.big i", line)) i.textContent = dur ? fmt(dur) : ""
    if (me === now) ride(me); else rest(me)
  }
  const tapes = me => [["played", middle()], ["coming", 0]].map(([side, x]) => [$(`.${side} .tape`, me.box), x])
  const loose = me => { me.off.forEach(stop => stop()); me.off = [] }
  function rest(me) { for (const [strip, x] of tapes(me)) if (strip) strip.style.transform = `translate3d(${x}px,0,0)`; for (const e of $$(".clock span,.big b", me.box)) e.textContent = "0:00" }
  function ride(me) {
    loose(me); if (!me.dur) return rest(me)
    me.off = tapes(me).map(([strip, x]) => Player.ride(strip, `translate3d(${x}px,0,0)`, `translate3d(${x - me.w}px,0,0)`, me.dur))
  }
  // Un brano entra in scena, o ne esce: solo lui si può toccare, e solo lui segue l'orologio (player.js)
  function act(me, on) {
    const line = $(".long", me.box); me.box.inert = !on
    for (const e of $$(".clock span,.big b", me.box)) e.toggleAttribute("data-now", on)
    for (const [name, value] of Object.entries({"data-scrub": "", role: "slider", tabindex: "0", "aria-label": "Posizione nel brano", "aria-valuemin": "0", "aria-valuenow": "0"})) on ? line.setAttribute(name, value) : line.removeAttribute(name)
    if (on) { ride(me); landed.then(() => { if (now === me) sharpen(me, me.t.art) }) } else loose(me)
  }

  // ---- La fila ----
  const place = at => -at * (L + GAP), put = x => { reel.style.transform = `translate3d(${x}px,0,0)` }
  let sliding = null
  function slide(speed = 0) {
    const from = shift(reel, "m41"), to = place(now.at); sliding?.cancel(); sliding = null
    if (RM()) { put(to); return around() }
    const mine = sliding = spring(reel, from - to, speed, d => `translate3d(${to + d}px,0,0)`, 300, 34)
    mine.finished.then(() => { if (sliding === mine) { sliding = null; around() } }, () => {})
  }
  // I vicini di chi suona. A fila ferma si toglie chi non serve più: il brano prima di tutti è già pronto quando lo si va a prendere
  function around() {
    for (const [d, t] of [[-1, Player.previous()], [1, Player.next()]]) {
      const there = songs.get(now.at + d)
      if (there && there.t.id === t?.id) { there.t = t; write(there); if (!sliding) rest(there) } else if (t && (!there || !sliding)) song(t, now.at + d)
      else if (there && !t) { there.box.remove(); songs.delete(there.at) }
    }
    if (!sliding) for (const me of songs.values()) if (Math.abs(me.at - now.at) > 1) { loose(me); me.box.remove(); songs.delete(me.at) }
  }
  // Il brano è cambiato, qui o altrove (dal foglio, dalle cuffie, perché è finito): se è uno dei vicini si va da lui
  let toward = 0, thrown = 0
  function go(t) {
    const near = d => songs.get(now.at + d)?.t.id === t.id, d = toward && near(toward) ? toward : near(1) ? 1 : near(-1) ? -1 : 1
    const old = now, lost = old.box.contains(document.activeElement)
    travel.drop(); act(old, false)
    now = near(d) ? songs.get(old.at + d) : song(t, old.at + d); now.t = t
    write(now); act(now, true); slide(thrown); toward = thrown = 0
    // Chi va avanti da tastiera non perde il posto: quei pulsanti sono usciti di scena, il play no
    if (lost) q(".cmds [data-toggle]").focus({preventScroll: true})
  }

  // ---- Contenuto ----
  function fill() {
    const t = Player.current(); if (!t) return
    if (!now) { now = song(t, 0); act(now, true) } else if (now.t.id !== t.id) go(t); else { now.t = t; write(now); tape(now); if (songs.size > 1) around() }
    el.style.setProperty("--accent", now.colors.accent)
    const set = q("[data-npset]")
    set.style.visibility = t.scope === "shared" ? "" : "hidden"; set.setAttribute("aria-pressed", String(!!t.inSet))
    Player.tick()
  }
  function fit() { L = reel.clientWidth; sliding?.cancel(); sliding = null; for (const me of songs.values()) tape(me); if (now) put(place(now.at)) }

  // ---- Il foglio: su, giù, e il dito che lo tiene ----
  let down = 0 // di quanti punti è sotto il suo posto
  const height = () => el.offsetHeight, up = at => Math.max(0, 1 - at / height())
  function lower(at) {
    down = at
    el.style.transform = at ? `translateY(${at}px)` : ""
    dim.style.opacity = DIM * up(at)
    if (!RM()) recede(up(at))
  }
  function glide(to, ms, then) {
    const from = down, app = $("#app")
    lower(to)
    if (RM()) return then?.()
    const timing = {duration: ms, easing: SHEET}
    dim.animate([{opacity: DIM * up(from)}, {opacity: DIM * up(to)}], timing)
    app?.animate([pose(up(from)), pose(up(to))], timing)
    el.animate([{transform: `translateY(${from}px)`}, {transform: `translateY(${to}px)`}], timing).finished.then(() => then?.(), () => {})
  }
  // Il dito prende la card dov'è in quel momento, anche mentre sta salendo o scendendo
  const hand = {
    take(at) {
      const y = shift(el, "m42")
      for (const e of [el, dim, $("#app")]) e?.getAnimations().forEach(a => a.cancel())
      lower(Math.max(0, y)); this.off = y - at; this.trail = trail(at)
    },
    move(at) { lower(Math.max(0, this.off + at)); this.trail.add(at) },
    // Un gesto deciso conta più della distanza: oltre `far` si chiude, ma basta anche un colpo
    end(far, cut) {
      const speed = this.trail.speed()
      if (!cut && (speed > .4 && down > 12 || speed > -.35 && down > height() * far)) leave(false, speed)
      else { glide(0, 320); shut() }
    }
  }

  // ---- Di lato: il brano prima e quello dopo ----
  const side = {
    take(at) {
      const x = shift(reel, "m41"); sliding?.cancel(); sliding = null; put(x); around()
      this.id = now.t.id; this.off = x - at; this.trail = trail(at)
    },
    move(at) {
      this.trail.add(at); if (this.id !== now.t.id) return
      const home = place(now.at), d = this.off + at - home
      this.d = songs.has(now.at - Math.sign(d)) ? d : d / 4; put(home + this.d)
    },
    end(cut) {
      // Se intanto il brano è finito e ne è partito un altro, il gesto non vale più
      if (this.id !== now.t.id) return
      // Un colpo vale per il suo verso, anche se la fila stava ancora arrivando da quello di prima; lento, conta quanto è lontana
      const speed = this.trail.speed(), d = this.d || 0, fast = Math.abs(speed) > .4, to = -Math.sign(fast ? speed : d); this.d = 0
      if (!cut && songs.has(now.at + to) && (fast || Math.abs(d) > L * .3)) { toward = to; thrown = speed * 1000; Player.step(to); toward = thrown = 0 }
      if (this.id === now.t.id) slide(speed * 1000)
    }
  }

  // ---- Il viaggio: il dito porta l'onda, il cursore resta fermo ----
  // Tutto si spegne tranne l'onda e il tempo, che sale sopra il dito. Al rilascio l'onda prosegue e frena; la foto torna quando è ferma
  let on = false, coast = 0
  function rise(high) {
    const big = $(".big", now.box), from = shift(big, "m42"); big.getAnimations().forEach(a => { if (!(a instanceof CSSTransition)) a.cancel() })
    if (RM()) big.style.transform = `translateY(${-high}px)`; else spring(big, from + high, 0, d => `translateY(${d - high}px)`, 530, 30.7)
  }
  const travel = {
    able: () => now.dur > 0 && now.w > 0 && !Player.lent(),
    take(at) {
      on = true; this.at = this.t = Player.position(); this.from = at; this.trail = trail(at); el.classList.add("travel")
      Player.hold(this.at)
      const line = $(".long", now.box); rise(Math.min(245, line.offsetTop + line.clientHeight * .62 - 90)); line.focus({preventScroll: true, focusVisible: false})
    },
    move(at) { if (!on) return; this.trail.add(at); this.to(this.at - (at - this.from) * now.dur / now.w) },
    // Un drop col dito non si prende giusto: vicino ci si aggancia, una battuta prima
    to(seconds) {
      this.t = Math.max(0, Math.min(now.dur - .5, seconds))
      const s = now.shape || {drops: [], dur: now.dur}, hit = secondsAt(s, this.t / s.dur, now.w)
      el.classList.toggle("caught", Math.abs(hit - this.t) > .001 && this.t < s.dur - .5); this.hit = hit; Player.hold(hit)
    },
    end(cut) {
      if (!on) return
      let v = -this.trail.speed() * 1000 * now.dur / now.w, last = performance.now()
      if (cut) return this.drop()
      if (Math.abs(v) * now.w / now.dur < 120 || RM()) return this.stop()
      const step = t => {
        const d = Math.min(32, t - last); last = t; this.to(this.t + v * d / 1000); v *= .994 ** d
        if (Math.abs(v) * now.w / now.dur < 14 || this.t <= 0 || this.t >= now.dur - .51) this.stop(); else coast = requestAnimationFrame(step)
      }
      coast = requestAnimationFrame(step)
    },
    // Si ferma qui: il brano salta al punto sotto il cursore
    stop() { if (on) { const to = this.hit; this.off(); Player.release(to ?? null) } },
    drop() { if (on) { this.off(); Player.release(null) } },
    off() { on = false; this.hit = undefined; cancelAnimationFrame(coast); el.classList.remove("travel", "caught"); rise(0) }
  }

  // Il dito che si appoggia ferma l'onda lanciata, ovunque cada: riparte da lì
  drag(el, e => {
    const {clientX: x, clientY: y} = e.touches[0], wave = !!e.target.closest(".long")
    travel.stop()
    const sail = () => { travel.take(x); return {move: t => travel.move(t.clientX), end: cut => travel.end(cut)} }
    const ok = wave && travel.able() && sail
    return {x, y, sail: ok, rest: ok}
  }, (it, dx, dy) => {
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (it.sail) return it.sail()
      side.take(it.x + dx); return {move: t => side.move(t.clientX), end: cut => side.end(cut)}
    }
    if (dy > 0) { hand.take(it.y + dy); return {move: t => hand.move(t.clientY), end: cut => hand.end(.25, cut)} }
  })
  // In una finestra stretta sul computer c'è il mouse: l'onda si porta anche con quello
  el.addEventListener("pointerdown", e => {
    if (e.pointerType !== "mouse" || e.button || !e.target.closest(".long") || !travel.able()) return
    travel.stop(); travel.take(e.clientX)
    const off = new AbortController(), opt = {signal: off.signal}
    addEventListener("pointermove", m => travel.move(m.clientX), opt)
    for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => { off.abort(); travel.end(ev === "pointercancel") }, opt)
  })
  el.addEventListener("click", e => {
    const b = e.target.closest("button")
    // Il comando lo esegue player.js subito dopo: qui si sa solo da che parte andare, se i due vicini sono lo stesso brano
    if (b?.dataset.step) { toward = +b.dataset.step; setTimeout(() => { toward = 0 }) }
    if (b && "npmix" in b.dataset) mixSheet(now.t)
    // Un tocco sulla copertina suona e ferma, come il play
    if (!b && e.target.closest(".song") && !e.target.closest(".long")) Player.toggle()
  })

  // ---- Entrare ----
  L = reel.clientWidth; fill(); put(0)
  const play = q(".cmds [data-toggle]"), playing = Player.isPlaying()
  play.innerHTML = use(playing ? "pause" : "play"); play.setAttribute("aria-label", playing ? "Pausa" : "Ascolta")
  for (const b of $$("[data-step]", el)) b.disabled = !Player.next()
  down = height()
  if (pulled) { lower(down); land() } else if (calm) { lower(0); land(); shut() } else { glide(0, 320, land); shut() }
  // I vicini si preparano a card ferma: la salita non deve aspettarli
  landed.then(() => setTimeout(() => { if (el.isConnected && !sliding) around() }, 60))
  for (const n of [Player.previous(), Player.next()]) if (n && coverUrl(n)) new Image().src = coverUrl(n)

  return {
    fill, fit, hand, shape: () => { tape(now); Player.tick() },
    // Lanciata col dito, la card continua alla velocità che aveva
    out(speed, done) { travel.drop(); glide(height(), speed > 0 ? Math.min(320, Math.max(160, (height() - down) / speed)) : 320, done) },
    clear() { travel.drop(); songs.forEach(loose) }
  }
}
