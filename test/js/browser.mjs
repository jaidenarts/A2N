// Quel poco di browser che serve per importare i moduli dell'interfaccia in Node e provarne le regole, senza una pagina
globalThis.matchMedia ??= () => ({matches: false, addEventListener() {}})
globalThis.addEventListener ??= () => {}
globalThis.document ??= {addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: {}, body: {}}
globalThis.Audio ??= class { paused = true; addEventListener() {} pause() {} }
