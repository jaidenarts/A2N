defmodule A2NWeb.A2NComponents do
  @moduledoc """
  I pezzi dell'interfaccia A2N. Una regola sola: fuori le copertine, dentro l'onda. Negli elenchi foto,
  nomi e dati; l'onda del brano si vede entrandoci (assets/js/a2n/inside.js).
  """
  use Phoenix.Component

  use Phoenix.VerifiedRoutes,
    endpoint: A2NWeb.Endpoint,
    router: A2NWeb.Router,
    statics: A2NWeb.static_paths()

  alias A2N.Library.{Lifecycle, Mix}
  alias A2NWeb.Present

  @types [
    {:original, "Originale", "Originali"},
    {:edit, "Edit", "Edit"},
    {:remix, "Remix", "Remix"},
    {:mashup, "Mashup", "Mashup"},
    {:bootleg, "Bootleg", "Bootleg"},
    {:tool, "Tool", "Tool e acapella"}
  ]
  def types, do: @types
  def type_label(t), do: @types |> List.keyfind(t, 0, hd(@types)) |> elem(1)
  def type_plural(t), do: @types |> List.keyfind(t, 0, hd(@types)) |> elem(2)

  @doc "Icona dello sprite (Phosphor, griglia 256)."
  attr :name, :string, required: true
  attr :class, :string, default: nil

  def ic(assigns) do
    ~H"""
    <svg class={@class} aria-hidden="true"><use href={"#" <> @name} /></svg>
    """
  end

  @doc "Il marchio A2N (tracciato originale del brand book)."
  attr :class, :string, default: "mark"

  def mark(assigns) do
    ~H"""
    <svg class={@class} aria-hidden="true"><use href="#mark" /></svg>
    """
  end

  @doc "Copertina dal file; se manca, la foto blu sfocata del duo con un ritaglio diverso per brano."
  attr :track, :map, required: true
  attr :size, :atom, default: :thumb, doc: ":thumb (256 px) nelle righe, :mid (600) dove è grande"

  attr :eager, :boolean,
    default: false,
    doc:
      "true per le copertine visibili all'apertura: partono col primo HTML, senza aspettare il CSS"

  def cover(assigns) do
    assigns = assign(assigns, :url, Present.cover_url(assigns.track, assigns.size))

    # <img> e non sfondo CSS: Safari scarica gli sfondi di tutte le righe (100 copertine aprendo una serata
    # da 100 brani, anche con content-visibility), le <img loading="lazy"> solo quelle vicine allo schermo.
    # Le prime visibili sono "eager": partono col primo HTML senza aspettare il CSS (in 3G -0,7 s alla prima).
    ~H"""
    <span
      class={["cover", is_nil(@url) && "fb"]}
      style={is_nil(@url) && "--fp:#{Present.fallback_pos(@track)}"}
    ><img
      :if={@url}
      src={@url}
      alt=""
      loading={if @eager, do: "eager", else: "lazy"}
      fetchpriority={@eager && "high"}
      decoding="async"
    /></span>
    """
  end

  @doc """
  Una serata è la fila delle sue copertine, in ordine (fino a 16), o la foto scelta. Dentro la serata (`id`) la fila si
  scorre col dito e, dove ti fermi, parte la canzone (assets/js/a2n/covers.js): lì la foto scelta è la prima della fila.
  """
  attr :crate, :map, required: true
  attr :tracks, :list, required: true
  attr :id, :string, default: nil
  attr :eager, :boolean, default: false
  slot :inner_block

  def strip(assigns) do
    assigns =
      assign(assigns,
        photo: Present.crate_cover_url(assigns.crate),
        rolls: assigns.id && assigns.tracks != [],
        first: Enum.take(assigns.tracks, 16)
      )

    ~H"""
    <div class={["strip", @photo && "picked", !@photo && @first == [] && "void"]} id={@id}>
      <.chosen :if={@photo && !@rolls} src={@photo} eager={@eager} />
      <%!-- Dopo il primo disegno la fila è del browser. Se cambia la foto scelta cambia l'id, e il server la ridisegna --%>
      <div
        :if={@rolls || !@photo}
        class="slats"
        id={@rolls && "#{@id}-slats-#{:erlang.phash2(@photo)}"}
        phx-update={@rolls && "ignore"}
      >
        <div class="run">
          <div class="view">
            <i :if={@photo} class="slat poster"><.chosen src={@photo} eager={@eager} /></i>
            <%!-- Dall'elenco, la prima si chiede grande già al tocco: quando la serata si apre è nitida (crossing.js) --%>
            <i
              :for={{t, i} <- Enum.with_index(@first)}
              class="slat"
              data-slat={t.id}
              data-big={i == 0 && !@rolls && Present.cover_url(t)}
            ><.cover track={t} eager={@eager} /></i>
          </div>
        </div>
      </div>
      {render_slot(@inner_block)}
    </div>
    """
  end

  attr :src, :string, required: true
  attr :eager, :boolean, default: false

  defp chosen(assigns) do
    ~H"""
    <img
      class="chosen"
      src={@src}
      alt=""
      loading={if @eager, do: "eager", else: "lazy"}
      decoding="async"
    />
    """
  end

  attr :user, :map, required: true
  attr :title, :string, default: nil

  def avatar(assigns) do
    ~H"""
    <span
      class="av"
      style={"--pc:#{Present.user_color(@user)}"}
      title={@title || Present.user_name(@user)}
    >{String.first(Present.user_name(@user))}</span>
    """
  end

  @doc "In cima alla pagina: marchio, ricerca e profilo su telefono, la ricerca sul computer."
  attr :q, :string, default: ""
  attr :user, :map, required: true
  attr :search, :boolean, default: false

  attr :title, :string,
    default: nil,
    doc: "sul telefono sta al posto del marchio: titolo e comandi in una riga sola"

  slot :inner_block, doc: "altri comandi, prima del profilo"

  def top_bar(assigns) do
    ~H"""
    <div class={["topbar", !@search && "m-only"]} id="topbar" phx-hook="Search">
      <h1 :if={@title} class="m-only">{@title}</h1>
      <.link :if={!@title} class="brand m-only" navigate={~p"/"} aria-label="A2N, vai alla libreria"><.mark /></.link>
      <form :if={@search} class="search" id="searchBox" role="search" phx-update="ignore">
        <label class="sr" for="q">Cerca</label><.ic name="search" />
        <input
          id="q"
          name="q"
          type="search"
          placeholder="Titolo, artista, BPM o tonalità"
          value={@q}
          autocomplete="off"
          data-1p-ignore
          data-lpignore="true"
          enterkeyhint="search"
        />
        <button type="button" class="ib" data-clearq aria-label="Chiudi ricerca"><.ic name="x" /></button>
      </form>
      <button :if={@search} type="button" class="ib m-only" data-opensearch aria-label="Cerca"><.ic name="search" /></button>
      {render_slot(@inner_block)}
      <button
        type="button"
        class="ib m-only"
        data-profile
        data-name={Present.user_name(@user)}
        aria-label="Il tuo profilo"
      ><.avatar user={@user} /></button>
    </div>
    """
  end

  @doc "Sul Mac chi suona sta in testa alle liste (Libreria, La mia lista, serate): lo riempie stage.js. Altrove non si vede."
  attr :any, :boolean, required: true, doc: "la pagina ha brani: il posto si tiene da subito"

  def stage(assigns) do
    ~H"""
    <section class="stage" id="stage" phx-update="ignore" data-any={@any} aria-label="In ascolto">
    </section>
    """
  end

  @doc "La barra in basso che ne tiene comandi e onda quando la testata esce scorrendo."
  def dock(assigns) do
    ~H"""
    <div class="dock" id="dock" phx-update="ignore" role="region" aria-label="Lettore" hidden></div>
    """
  end

  @doc "Quanti brani stai guardando, l'ordine e la vista. Con un filtro o una ricerca la stessa riga dice quanti ne restano."
  attr :title, :string, required: true

  def list_header(assigns) do
    ~H"""
    <div class="list-header">
      <h2 class="lede" data-list-title={@title} tabindex="-1" aria-live="polite" aria-atomic="true">
        {@title}
      </h2>
      <button
        type="button"
        class="ib reset-list"
        data-resetfilters
        aria-controls="list"
        aria-label="Azzera filtri e ricerca"
        title="Azzera filtri e ricerca"
        hidden
      ><.ic name="x" /></button>
      <div class="ltools">
        <.sort_button />
        <.view_switch class="vw" />
      </div>
    </div>
    """
  end

  attr :class, :string, default: nil

  def sort_button(assigns) do
    ~H"""
    <button
      type="button"
      class={["sortbtn", @class]}
      data-sortmenu
      aria-haspopup="menu"
      aria-expanded="false"
    ><span class="sr">Ordina per </span><span data-sortlabel>Recenti</span><.ic name="down" /></button>
    """
  end

  @doc "Righe o copertine. Con `flip` si vede solo il pulsante della vista in cui si va (library.css)."
  attr :class, :string, required: true

  def view_switch(assigns) do
    ~H"""
    <div class={@class} role="group" aria-label="Vista">
      <button type="button" class="ib" data-viewmode="list" aria-label="Lista"><.ic name="rows" /></button>
      <button type="button" class="ib" data-viewmode="cards" aria-label="Copertine"><.ic name="grid" /></button>
    </div>
    """
  end

  @doc """
  I filtri: una riga, una scelta alla volta. Prima tutti, poi cosa sta succedendo (in scadenza, nuovi, in set), poi i tipi.
  """
  attr :tracks, :list, required: true
  attr :glance, :list, default: [], doc: "{chiave, quanti, etichetta, spiegazione}"
  slot :inner_block, doc: "cosa sta davanti ai filtri"

  def filters(assigns) do
    ~H"""
    <div class="filters" role="group" aria-label="Filtra i brani">
      {render_slot(@inner_block)}
      <button type="button" class="chip" data-ftype="" aria-pressed="true" aria-controls="list">
        Tutti<b class="num">{length(@tracks)}</b>
      </button>
      <button
        :for={{k, n, label, hint} <- @glance}
        :if={n > 0}
        type="button"
        class={["chip", k == "hot" && "alert"]}
        data-focus={k}
        aria-pressed="false"
        title={hint}
        aria-controls="list"
      >{label}<b class="num">{n}</b></button>
      <button
        :for={{id, _label, plural} <- types()}
        :if={Enum.any?(@tracks, &(&1.type == id))}
        type="button"
        class="chip"
        data-ftype={id}
        aria-pressed="false"
        aria-controls="list"
      >{plural}<b class="num">{Enum.count(@tracks, &(&1.type == id))}</b></button>
    </div>
    """
  end

  @doc "Messaggio quando filtri o ricerca (fatti nel browser) non lasciano nessun brano."
  def empty_filtered(assigns) do
    ~H"""
    <div class="empty" id="cempty" hidden>
      <h2>Nessun risultato</h2>
      <p>Prova con un’altra parola o un altro filtro.</p>
      <button type="button" class="ghost" data-resetfilters>Mostra tutti</button>
    </div>
    """
  end

  @doc """
  Una riga: copertina, titolo, artista e dati. Sul telefono i dati stanno sotto, sul computer in colonna: è
  lo stesso markup, cambia la griglia (a2n.css). In una serata si accende solo il dato che crea il problema
  col brano prima: "11A lontana", "118 BPM +24%".
  """
  attr :track, :map, required: true
  attr :ctx, :map, required: true
  attr :crate, :map, default: nil

  attr :rank, :any,
    default: nil,
    doc: "{bpm, tonalità, titolo}: posizioni per ordinare nel browser"

  attr :eager, :boolean, default: false, doc: "copertina chiesta subito (prime righe visibili)"
  attr :wave, :boolean, default: false, doc: "sul Mac la riga ha la sua onda"
  attr :prev, :any, default: nil, doc: "nella scaletta di una serata, il brano prima"
  attr :added_by, :any, default: nil, doc: "nella serata, l'id di chi ha messo il brano"

  def track_row(assigns) do
    t = assigns.track

    trouble =
      (assigns.crate && Mix.trouble(assigns.prev, t)) || %{level: nil, shift: nil, far?: nil}

    assigns =
      assign(assigns,
        level: to_string(trouble.level),
        shift: if(trouble.shift, do: " " <> trouble.shift),
        far: if(trouble.far?, do: " lontana"),
        status: if(assigns.crate, do: nil, else: status(t, assigns.ctx)),
        by: Present.owner(%{owner_id: assigns.added_by || t.owner_id}, assigns.ctx),
        search:
          [t.title, t.artist, t.genre, t.key, t.bpm]
          |> Enum.reject(&is_nil/1)
          |> Enum.join(" ")
          |> String.downcase()
      )

    ~H"""
    <div
      class="row"
      id={"t-#{@track.id}"}
      data-id={@track.id}
      data-key={@track.key}
      data-type={@track.type}
      data-s={@search}
      data-new={Present.new?(@track) && "1"}
      data-hot={Lifecycle.hot?(@track.expires_at) && "1"}
      data-set={@track.in_set && "1"}
      data-old={is_nil(@track.grid)}
      style={@rank && ranks(@rank)}
      data-track={Present.track_json(@track, @ctx, url: @eager)}
    >
      <button class="go" data-play={@track.id} aria-label={"Ascolta #{@track.title}"}></button>
      <.cover track={@track} eager={@eager} />
      <.ic :if={@wave} name="play" class="hint" />
      <div class="tx">
        <p class="tt" title={@track.title}><.track_title track={@track} /></p>
        <p class="ar"><.type_line track={@track} /></p>
      </div>
      <%!-- La sua onda in piccolo, solo sul Mac: la disegna il browser (stage.js) --%>
      <div :if={@wave} class="rwave" id={"w-#{@track.id}"} phx-update="ignore" aria-hidden="true">
      </div>
      <p class="dt num">
        <span :if={@track.bpm} class={["bpm", @shift && @level]}>{@track.bpm}<i> BPM</i>{@shift}</span>
        <span :if={@track.key} class={["key", @far && @level]}>{@track.key}{@far}</span>
        <.status :if={@status} status={@status} />
        <span :if={(@track.duration_s || 0) > 0} class="dur">{fmt(@track.duration_s)}</span>
      </p>
      <.avatar
        user={@by}
        title={"#{if @added_by, do: "Messo da", else: "Caricato da"} #{Present.user_name(@by)}"}
      />
      <button
        :if={!@crate}
        class={["ib pin", @track.scope != :shared && "off"]}
        data-inset={@track.id}
        aria-pressed={to_string(@track.in_set)}
        aria-label={"In set: #{@track.title} non scade"}
      ><.ic name="pin" class="o" /><.ic name="pin-on" class="f" /></button>
      <button
        class="ib"
        data-menu
        aria-haspopup="menu"
        aria-expanded="false"
        aria-label={"Altro per #{@track.title}"}
      ><.ic name="more" /></button>
      <button
        :if={@crate}
        class="ib grip"
        data-grip={@track.id}
        aria-label={"Sposta #{@track.title}. Frecce su e giù"}
      ><.ic name="grip" /></button>
    </div>
    """
  end

  defp ranks({bpm, key, title}), do: "--ob:#{bpm};--ok:#{key};--ot:#{title}"

  @doc "Il titolo: il nome, e la versione fra parentesi che pesa meno."
  attr :track, :map, required: true

  def track_title(assigns) do
    {name, version} = Present.split_title(assigns.track)
    assigns = assign(assigns, name: name, version: version && " " <> version)

    ~H"{@name}<i :if={@version}>{@version}</i>"
  end

  @doc "\"Edit · Artista\": il tipo si dice solo se non è un originale (il punto in mezzo lo mette il CSS)."
  attr :track, :map, required: true

  def type_line(assigns) do
    ~H"""
    <span :if={@track.type != :original} class={"ty ty-#{@track.type}"}>{type_label(@track.type)}</span>{Present.artist(
      @track
    )}
    """
  end

  # Perché un brano resta o quando se ne va. Dentro una serata non serve: lì non scade niente
  defp status(t, ctx) do
    cond do
      t.scope == :personal && MapSet.member?(ctx.shared_ids, t.id) -> "In comune"
      t.scope != :shared -> nil
      t.in_set -> "In set"
      MapSet.member?(ctx.in_crates, t.id) -> "In una serata"
      t.expires_at -> t.expires_at
      true -> nil
    end
  end

  attr :status, :any, required: true

  defp status(%{status: %DateTime{}} = assigns) do
    ~H"""
    <time
      class={["life", Lifecycle.hot?(@status) && "hot"]}
      datetime={DateTime.to_iso8601(@status)}
      data-expiry
    >{Present.expiry_label(@status)}</time>
    """
  end

  defp status(assigns) do
    ~H"""
    <span class={["life", @status != "In comune" && "safe"]}>{@status}</span>
    """
  end

  attr :title, :string, required: true
  slot :inner_block
  slot :action, doc: "pulsante sotto il testo (es. \"Carica un brano\")"

  def empty(assigns) do
    ~H"""
    <div class="empty">
      <h2>{@title}</h2>
      <p>{render_slot(@inner_block)}</p>
      <div :if={@action != []} class="acts">{render_slot(@action)}</div>
    </div>
    """
  end

  def fmt(s) when is_integer(s) and s > 0,
    do: "#{div(s, 60)}:#{s |> rem(60) |> Integer.to_string() |> String.pad_leading(2, "0")}"

  def fmt(_), do: ""
end
