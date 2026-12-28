// Il tuo profilo: spazio usato, nome, password, uscita. Foglio dal basso sul telefono, riquadro accanto al nome su iPad e Mac.
// Nome e password si aprono scorrendo di lato dentro la stessa finestra, che non cambia mai altezza: le tre schermate stanno
// una sull'altra nella stessa cella (profile.css), e sotto ogni campo c'è sempre una riga, per la regola o per l'errore.
import {$, $$, esc, use, isPhone, modal} from "./ui"
import {size, usageText} from "./usage"

const field = (name, label, hint, attrs, show = "") => `<label class="pr-field"><span>${label}</span><span class="pr-box"><input name="${name}" aria-describedby="pr-${name}" ${attrs}>${show}</span><small class="pr-hint" id="pr-${name}" data-hint="${esc(hint)}">${esc(hint)}</small></label>`
const step = (id, title, fields, action) => `<section class="pr-page pr-step" data-page="${id}" inert>
    <div class="pr-head"><button type="button" class="ib pr-back" data-back aria-label="Torna al profilo">${use("down")}</button><h2>${title}</h2></div>
    <form class="pr-form" data-save="save_${id}" novalidate>${fields}<button class="cta">${action}</button></form></section>`
const person = (color, name) => `<li><i style="background:${esc(color)}"></i><span>${esc(name)} <small class="num"></small></span><b class="num">0 MB</b></li>`

let current = null

export function openProfile(page, button) {
  // Un secondo tocco sull'ingranaggio la chiude, come i menu
  if (current?.isConnected) return current.shut()
  const other = page.el.dataset.other, name = button.dataset.name || ""
  const face = button.querySelector(".av") || button.closest(".me")?.querySelector(".av")
  const csrf = document.querySelector("meta[name='csrf-token']")?.content || ""

  modal(`<div class="pr-pages">
    <section class="pr-page pr-home" data-page="home">
      <div class="pr-head">${face ? face.outerHTML : ""}<h2 data-me>${esc(name)}</h2><button type="button" class="ib" data-x aria-label="Chiudi">${use("x")}</button></div>
      <section class="pr-use wait" aria-label="Spazio usato" aria-live="polite">
        <div class="pr-room"><h3>Spazio usato</h3><span class="num">0 MB di 5 GB</span></div>
        <div class="pr-bar"></div>
        <ul>${person("var(--ink-3)", "Tu")}${person("var(--ink-3)", other)}${person("var(--ink-3)", "Copertine e backup")}</ul>
        <p class="pr-note num">I primi 5 GB sono gratuiti.</p>
      </section>
      <div class="pr-rows">
        <button type="button" data-to="name"><span>Nome</span><span class="pr-value" data-me>${esc(name)}</span>${use("down")}</button>
        <button type="button" data-to="password"><span>Password</span><span class="pr-value">Cambia</span>${use("down")}</button>
        <a class="pr-out" href="/sign-out" data-method="delete" data-to="/sign-out" data-csrf="${esc(csrf)}"><span>Esci</span>${use("signout")}</a>
      </div>
    </section>
    ${step("name", "Nome", field("name", "Nome", `Lo vede anche ${other}.`, `value="${esc(name)}" maxlength="30" autocomplete="nickname" enterkeyhint="done" data-1p-ignore data-lpignore="true"`), "Salva nome")}
    ${step("password", "Password",
      field("current", "Password attuale", "Quella con cui entri adesso.", `type="password" autocomplete="current-password" enterkeyhint="next"`)
      + field("new", "Nuova password", "Almeno 10 caratteri.", `type="password" autocomplete="new-password" enterkeyhint="done"`, `<button type="button" class="pr-show" aria-label="Mostra la nuova password">Mostra</button>`),
      "Cambia password")}
  </div>`, (m, close) => {
    current = m; m.shut = close
    let from = null // la riga da cui si è entrati: tornando, il fuoco va lì

    // Su iPhone il cursore lo disegna il sistema, e mentre il foglio si muove resta indietro, sotto il campo sbagliato:
    // torna quando tutto è fermo (visto in Safari il 28/12/2026)
    let settle
    const moving = () => { m.classList.add("moving"); clearTimeout(settle); settle = setTimeout(() => m.classList.remove("moving"), 420) }

    const show = id => {
      moving()
      for (const p of $$(".pr-page", m)) p.inert = p.dataset.page !== id
      if (id === "home") {
        for (const f of $$("form", m)) f.reset()
        for (const i of $$("input", m)) hint(i)
        for (const b of $$(".pr-show", m)) reveal(b, false)
        ;(from || m).focus({preventScroll: true})
      } else $(`[data-page=${id}] input`, m).focus({preventScroll: true})
      lift()
    }
    m.back = () => { if (!$("[data-page=home]", m).inert) return false; show("home"); return true }

    $("[data-x]", m).onclick = close
    for (const b of $$("button[data-to]", m)) b.onclick = () => { from = b; show(b.dataset.to) }
    for (const b of $$("[data-back]", m)) b.onclick = m.back
    for (const b of $$(".pr-show", m)) b.onclick = () => reveal(b, b.previousElementSibling.type === "password")
    for (const i of $$("input", m)) i.oninput = () => hint(i)
    // «Avanti» sulla tastiera porta al campo dopo, se è ancora vuoto: non manda un modulo a metà
    $("[name=current]", m).onkeydown = e => { const next = $("[name=new]", m); if (e.key === "Enter" && !next.value) { e.preventDefault(); next.focus({preventScroll: true}) } }
    for (const f of $$("form", m)) f.onsubmit = e => { e.preventDefault(); save(page, m, f).then(ok => { if (ok) show("home") }) }

    page.pushEvent("storage_usage", {}, u => fill($(".pr-use", m), u))

    // ---- La tastiera del telefono ----
    // Il foglio sale solo di quanto serve perché il modulo le resti sopra. Il conto parte da dove il foglio poggia, non dall'altezza
    // della finestra: Safari a volte sposta la pagina da sé, e così lo spostamento è già dentro.
    const view = window.visualViewport
    const set = y => { if ((m.style.getPropertyValue("--lift") || "0px") !== y) { moving(); m.style.setProperty("--lift", y) } }
    const lift = () => {
      const form = $$("form", m).find(f => !f.closest("[inert]")), bottom = m.offsetTop + m.offsetHeight
      const hidden = form && view && view.scale < 1.01 ? bottom - view.offsetTop - view.height : 0
      if (hidden <= 0) return set("0px")
      const need = el => { let y = 0; for (let e = el; e && e !== m; e = e.offsetParent) y += e.offsetTop; return Math.max(0, hidden + 8 - (m.offsetHeight - y - el.offsetHeight)) }
      // Se il modulo intero non ci sta conta il campo che si sta scrivendo, e se non ci sta nemmeno quello la sua casella
      const at = document.activeElement?.closest?.(".pr-field"), writing = at && view.height < at.offsetHeight + 8 ? $(".pr-box", at) : at, all = need(form)
      set(`${Math.round(all <= m.offsetTop || !writing ? all : Math.max(m.offsetTop, need(writing)))}px`)
    }
    // ---- Accanto al nome (iPad e Mac) si chiude toccando la pagina, come i menu ----
    // Solo la pagina: i riquadri dei gestori di password stanno fuori da quella, e lì si deve poter cliccare
    const inPage = el => el.closest?.("[data-phx-main],#player-root"), shut = () => !m.isConnected || m.classList.contains("out")
    const outside = e => { if (!isPhone() && !button.contains(e.target) && inPage(e.target)) close() }
    // In Safari il Tab salta i pulsanti e dall'ultimo campo esce dalla finestra: il giro lo si fa qui, uguale ovunque
    const walk = e => {
      if (e.key !== "Tab") return
      e.preventDefault(); e.stopPropagation()
      const all = $$("button,input,a", m).filter(x => !x.closest("[inert]")), at = all.indexOf(document.activeElement)
      all.at(e.shiftKey ? Math.max(at, 0) - 1 : (at + 1) % all.length).focus({preventScroll: true})
    }
    const tidy = () => {
      if (!shut()) return
      gone.disconnect(); document.removeEventListener("pointerdown", outside, true)
      for (const type of ["resize", "scroll"]) view?.removeEventListener(type, lift)
    }
    const gone = new MutationObserver(tidy)
    gone.observe(m, {attributes: true, attributeFilter: ["class"]}); gone.observe(document.body, {childList: true})
    document.addEventListener("pointerdown", outside, true); m.addEventListener("keydown", walk, true)
    for (const type of ["resize", "scroll"]) view?.addEventListener(type, lift)
    m.addEventListener("focusin", lift)
  }, "profile", {from: button, back: m => m.back()})
}

const reveal = (b, on) => {
  b.previousElementSibling.type = on ? "text" : "password"
  b.textContent = on ? "Nascondi" : "Mostra"; b.setAttribute("aria-label", `${b.textContent} la nuova password`)
}

// La riga sotto il campo: l'errore, o di nuovo la sua regola
function hint(input, error) {
  const f = input.closest(".pr-field"), line = $(".pr-hint", f)
  f.classList.toggle("bad", !!error); line.textContent = error || line.dataset.hint
  error ? input.setAttribute("aria-invalid", "true") : input.removeAttribute("aria-invalid")
}

// Le regole le conosce il server: qui si mostra cosa risponde. Ciò che si è scritto resta, si corregge e si riprova
async function save(page, m, form) {
  const button = $(".cta", form); if (button.getAttribute("aria-busy")) return false
  button.setAttribute("aria-busy", "true")
  let reply
  try { reply = await page.pushEvent(form.dataset.save, Object.fromEntries(new FormData(form))) }
  catch (_) { reply = {errors: {[$("input", form).name]: "Non sei collegato. Riprova tra poco."}} }
  button.removeAttribute("aria-busy")
  if (reply?.ok) {
    for (const el of $$("[data-me]", m)) el.textContent = reply.name
    // form.reset() riporta il campo al nome nuovo, non a quello con cui la finestra si è aperta
    $("[name=name]", m).defaultValue = reply.name
    return true
  }
  const inputs = $$("input", form), errors = reply?.errors || {}
  for (const i of inputs) hint(i, errors[i.name])
  const first = inputs.find(i => errors[i.name])
  if (first && !form.closest("[inert]")) { first.focus({preventScroll: true}); first.select() }
  return false
}

function fill(el, u) {
  if (!el || !u?.free) return
  const say = usageText(u), people = u.people || [], me = people.find(p => p.me), them = people.find(p => !p.me)
  const parts = [[me, me?.bytes], [them, them?.bytes], [null, u.other]], rows = $$("li", el)
  if (say.state) el.classList.add(say.state)
  $("h3", el).textContent = say.title; $(".pr-room span", el).textContent = say.figure; $(".pr-note", el).textContent = say.note
  $(".pr-bar", el).innerHTML = parts.map(([p, bytes]) => bytes > 0 ? `<i style="width:${Math.min(100, bytes / u.free * 100)}%;background:${esc(p?.color || "var(--ink-3)")}"></i>` : "").join("")
  parts.forEach(([p, bytes], n) => {
    if (p) { $("i", rows[n]).style.background = p.color; $("small", rows[n]).textContent = `${p.count} ${p.count === 1 ? "brano" : "brani"}` }
    $("b", rows[n]).textContent = size(bytes || 0)
  })
  el.classList.remove("wait")
}
