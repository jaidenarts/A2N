defmodule A2NWeb.A2NComponents do
  @moduledoc """
  I pezzi dell'interfaccia A2N, con lo stesso markup del prototipo (design/a2n-prototipo.html)
  così che lo stile del brand book valga identico.
  """
  use Phoenix.Component

  use Phoenix.VerifiedRoutes,
    endpoint: A2NWeb.Endpoint,
    router: A2NWeb.Router,
    statics: A2NWeb.static_paths()

  alias A2N.Library.Lifecycle
  alias A2NWeb.Present

  @types [
    {:original, "Originale", "Originali", "var(--t-original)"},
    {:edit, "Edit", "Edit", "var(--t-edit)"},
    {:remix, "Remix", "Remix", "var(--t-remix)"},
    {:mashup, "Mashup", "Mashup", "var(--t-mashup)"},
    {:bootleg, "Bootleg", "Bootleg", "var(--t-bootleg)"},
    {:tool, "Tool", "Tool e acapella", "var(--t-tool)"}
  ]
  def types, do: @types

  def type_label(t),
    do:
      @types |> List.keyfind(t, 0, {t, "Originale", "Originali", "var(--t-original)"}) |> elem(1)

  def type_plural(t),
    do:
      @types |> List.keyfind(t, 0, {t, "Originale", "Originali", "var(--t-original)"}) |> elem(2)

  def type_color(t), do: @types |> List.keyfind(t, 0, {t, "", "", "var(--t-original)"}) |> elem(3)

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
  attr :tag, :string, default: "div"

  attr :eager, :boolean,
    default: false,
    doc:
      "true per le copertine visibili all'apertura: partono col primo HTML, senza aspettare il CSS"

  def cover(assigns) do
    assigns =
      assign(assigns,
        url: Present.cover_url(assigns.track),
        fp: Present.fallback_pos(assigns.track)
      )

    # Tag chiuso in modo esplicito: "<div />" in HTML non si chiude e rompe la pagina.
    # <img> e non sfondo CSS: Safari scarica gli sfondi di tutte le righe (100 copertine aprendo una serata
    # da 100 brani, anche con content-visibility), le <img loading="lazy"> solo quelle vicine allo schermo.
    # Le prime visibili sono "eager": partono col primo HTML senza aspettare il CSS (in 3G -0,7 s alla prima).
    ~H"""
    <span :if={@tag == "span"} class={["cover", is_nil(@url) && "fb"]} style={!@url && "--fp:#{@fp}"}><img
      :if={@url}
      src={@url}
      alt=""
      loading={if @eager, do: "eager", else: "lazy"}
      fetchpriority={@eager && "high"}
      decoding="async"
    /></span>
    <div :if={@tag != "span"} class={["cover", is_nil(@url) && "fb"]} style={!@url && "--fp:#{@fp}"}>
      <img
        :if={@url}
        src={@url}
        alt=""
        loading={if @eager, do: "eager", else: "lazy"}
        fetchpriority={@eager && "high"}
        decoding="async"
      />
    </div>
    """
  end

  @doc "Immagine scelta per la serata, a tutta superficie. Va mostrata solo se c'è (`crate_cover_url` non nil)."
  attr :crate, :map, required: true
  attr :eager, :boolean, default: false

  def crate_cover(assigns) do
    assigns = assign(assigns, :url, Present.crate_cover_url(assigns.crate))

    ~H"""
    <span class="cover"><img
      src={@url}
      alt=""
      loading={if @eager, do: "eager", else: "lazy"}
      fetchpriority={@eager && "high"}
      decoding="async"
    /></span>
    """
  end

  attr :user, :map, required: true
  attr :size, :string, default: "sm"
  attr :title, :string, default: nil

  def avatar(assigns) do
    ~H"""
    <span
      class={["av", @size]}
      style={"--pc:#{Present.user_color(@user)}"}
      title={@title || Present.user_name(@user)}
    >
      {String.first(Present.user_name(@user))}
    </span>
    """
  end

  @doc "Barra in alto: ricerca, Carica brani, avatar e marchio su telefono."
  attr :q, :string, default: ""
  attr :user, :map, required: true
  attr :search, :boolean, default: true
  attr :upload_to, :string, default: "/carica"

  def top_bar(assigns) do
    ~H"""
    <div class="top" id="topbar" phx-hook="Search">
      <.link class="brand m-only" navigate={~p"/"} aria-label="A2N, vai alla libreria"><.mark /></.link>
      <form :if={@search} class="search" id="searchBox" role="search" phx-update="ignore">
        <span class="sr">Cerca</span><.ic name="search" />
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
        <button type="button" class="clear" data-clearq aria-label="Chiudi ricerca"><.ic name="x" /></button>
      </form>
      <span class="sp"></span>
      <button :if={@search} type="button" class="ib m-only" data-opensearch aria-label="Cerca"><.ic name="search" /></button>
      <.link class="cta d-only" navigate={@upload_to}><.ic name="up" />Carica brani</.link>
      <button
        type="button"
        class="m-only avbtn"
        data-profile
        data-name={Present.user_name(@user)}
        aria-label="Il tuo profilo"
      ><.avatar user={@user} size="" /></button>
    </div>
    """
  end

  attr :title, :string, default: "Tutti i brani"

  def list_header(assigns) do
    ~H"""
    <div class="sec-row list-header">
      <div class="list-summary">
        <h2 class="h-sec" data-list-title={@title} tabindex="-1" aria-live="polite" aria-atomic="true">
          {@title}
        </h2>
        <button
          type="button"
          class="reset-list"
          data-resetfilters
          aria-controls="list"
          aria-label="Azzera filtri e ricerca"
          title="Azzera filtri e ricerca"
          hidden
        ><.ic name="x" /></button>
      </div>
      <.list_tools />
    </div>
    """
  end

  @doc "Filtri per tipo."
  attr :tracks, :list, required: true
  attr :type, :any, default: nil

  def chips(assigns) do
    ~H"""
    <div class="chips" role="tablist" aria-label="Filtra per tipo">
      <button type="button" role="tab" aria-selected="true" class="chip on" data-ftype="">
        Tutti<span class="n">{length(@tracks)}</span><span class="indicator" aria-hidden="true"></span>
      </button>
      <button
        :for={{id, _label, plural, color} <- types()}
        :if={Enum.any?(@tracks, &(&1.type == id))}
        type="button"
        role="tab"
        aria-selected="false"
        class="chip"
        data-ftype={id}
        style={"--tc:#{color}"}
      >
        {plural}<span class="n">{Enum.count(@tracks, &(&1.type == id))}</span><span
          class="indicator"
          aria-hidden="true"
        ></span>
      </button>
    </div>
    """
  end

  @doc "Messaggio quando filtri o ricerca (fatti nel browser) non lasciano nessun brano."
  def empty_filtered(assigns) do
    ~H"""
    <div class="empty cempty" id="cempty" hidden>
      <h3>Nessun risultato</h3>
      <p>Prova con un’altra parola o un altro filtro.</p>
      <button type="button" class="ghost" data-resetfilters>Mostra tutti</button>
    </div>
    """
  end

  @doc "Ordina (Recenti, BPM, Tonalità, A–Z) e vista Lista / Card, a destra del titolo della sezione."
  attr :sort, :string, default: "recent"

  def list_tools(assigns) do
    ~H"""
    <div class="ltools">
      <button type="button" class="sortbtn" data-sortmenu aria-haspopup="menu" aria-label="Ordina">
        <.ic name="sort" /><span data-sortlabel>Recenti</span>
      </button>
      <div class="vw" role="group" aria-label="Vista">
        <button type="button" data-viewmode="list" aria-label="Vista lista" title="Lista"><.ic name="rows" /></button>
        <button type="button" data-viewmode="cards" aria-label="Vista card" title="Card"><.ic name="grid" /></button>
      </div>
    </div>
    """
  end

  @doc "Card grande per \"In scadenza\"."
  attr :track, :map, required: true
  attr :ctx, :map, required: true
  attr :eager, :boolean, default: false, doc: "copertina chiesta subito (prime schede visibili)"

  def card(assigns) do
    ~H"""
    <div class="card" data-track={Present.track_json(@track, @ctx)}>
      <div class="artwork">
        <.cover track={@track} eager={@eager} />
        <button class="play" data-play={@track.id} aria-label={"Ascolta #{@track.title}"}><.ic name="play" /></button>
        <.expiry :if={Lifecycle.hot?(@track.expires_at)} at={@track.expires_at} class="art-date" />
        <div class="badges">
          <span class="gp" style={"--tc:#{type_color(@track.type)}"}><i></i>{type_label(@track.type)}</span>
          <a class="gp btn" href={~p"/download/#{@track.id}"} aria-label={"Scarica #{@track.title}"}><.ic name="dl" /></a>
        </div>
      </div>
      <div class="t" title={@track.title}>{@track.title}</div>
      <div class="a">
        <.avatar user={Present.owner(@track, @ctx)} />
        <span class="an">{@track.artist}</span>
        <span :if={@track.bpm} class="d num">{@track.bpm} BPM · {@track.key}</span>
      </div>
    </div>
    """
  end

  @doc "Riga di brano: copertina, titolo, onda, tipo, BPM, tonalità, chi, scadenza, azioni."
  attr :track, :map, required: true
  attr :ctx, :map, required: true
  attr :crate, :map, default: nil

  attr :rank, :any,
    default: nil,
    doc: "{bpm, tonalità, titolo}: posizioni per ordinare nel browser"

  attr :eager, :boolean, default: false, doc: "copertina chiesta subito (prime righe visibili)"

  attr :prev, :any,
    default: nil,
    doc: "nella scaletta di una serata, il brano prima: per il semaforo del passaggio"

  attr :added_by, :any, default: nil, doc: "nella serata, l'id di chi ha messo il brano"

  def track_row(assigns) do
    t = assigns.track

    assigns =
      assign(assigns,
        hot: Lifecycle.hot?(t.expires_at),
        deadline: t.scope == :shared && !t.in_set && !assigns.crate && t.expires_at,
        in_crate: MapSet.member?(assigns.ctx.in_crates, t.id),
        shared_access: t.scope == :personal && MapSet.member?(assigns.ctx.shared_ids, t.id),
        menu: Present.menu_json(t, assigns.ctx, assigns.crate),
        tx: assigns.crate && A2N.Library.Mix.transition(assigns.prev, t),
        search:
          [t.title, t.artist, t.genre, t.key, t.bpm]
          |> Enum.reject(&is_nil/1)
          |> Enum.join(" ")
          |> String.downcase(),
        style:
          case assigns.rank do
            {b, k, ti} -> "--p1:#{hd(Present.palette(t))};--ob:#{b};--ok:#{k};--ot:#{ti}"
            _ -> "--p1:#{hd(Present.palette(t))}"
          end
      )

    ~H"""
    <div
      class="row"
      id={"t-#{@track.id}"}
      data-id={@track.id}
      data-key={@track.key}
      data-bpm={@track.bpm}
      data-type={@track.type}
      data-s={@search}
      data-new={Present.new?(@track) && "1"}
      data-hot={@hot && "1"}
      data-set={@track.in_set && "1"}
      style={@style}
      data-track={Present.track_json_light(@track, @ctx, url: @eager)}
      data-old={is_nil(@track.grid)}
    >
      <button class="art" data-play={@track.id} aria-label={"Ascolta #{@track.title}"}>
        <.cover track={@track} eager={@eager} />
        <span class="pp"><span><.ic name="play" /></span></span>
      </button>
      <div>
        <div class="tt" title={@track.title}>{@track.title}</div>
        <div class="artist-line">
          <div class="ar">{@track.artist}</div>
          <span :if={@shared_access && !@crate} class="m-st">In comune</span>
          <.expiry :if={@deadline && !@in_crate} at={@deadline} class="m-st" />
          <span :if={@track.in_set && !@crate} class="m-st">In set</span>
          <span :if={@tx} class={["m-st tx-note", "tx-#{elem(@tx, 0)}"]}>
            <i class="txdot" aria-hidden="true"></i><span aria-hidden="true">{elem(@tx, 2)}</span><span class="sr">Passaggio dal brano prima, {tx_word(
              elem(@tx, 0)
            )}: {elem(@tx, 1)}.</span>
          </span>
        </div>
        <%!-- Colonne fisse (tipo · BPM · tonalità · stato): una riga sotto l'altra i valori stanno in colonna --%>
        <div class="mmeta">
          <span class="tp" style={"--tc:#{type_color(@track.type)}"}>{type_label(@track.type)}</span>
          <span class="m-bpm num">{@track.bpm}<small :if={@track.bpm}>BPM</small></span>
          <span class="m-key" style={@track.key && "color:#{key_color(@track.key)}"}>{@track.key}</span>
        </div>
        <%!-- Telefono: se il passaggio non è verde il motivo ha una riga sua (nell'angolo copriva la tonalità) --%>
        <div
          :if={@tx && elem(@tx, 0) != :good}
          class={["tx-line", "tx-#{elem(@tx, 0)}"]}
          aria-hidden="true"
        >
          <i class="txdot"></i>{elem(@tx, 2)}
        </div>
      </div>
      <div class="c-wave">
        <canvas
          data-wave={@track.id}
          data-seek
          data-peaks={Present.peaks_attr(@track)}
          aria-hidden="true"
        ></canvas>
      </div>
      <div class="c-type">
        <button
          class="tp"
          data-type-menu
          style={"--tc:#{type_color(@track.type)}"}
          aria-haspopup="menu"
          aria-expanded="false"
          aria-label={"Tipo: #{type_label(@track.type)}. Cambia"}
        >
          {type_label(@track.type)}<.ic name="down" />
        </button>
      </div>
      <div class="c-bpm bpm num">
        {@track.bpm}<small :if={(@track.duration_s || 0) > 0} title="Durata"><span class="sr">Durata </span>{fmt(
          @track.duration_s
        )}</small>
      </div>
      <div class="c-key key" style={"--kc:#{key_color(@track.key)}"}>
        <.tx :if={@tx} tx={@tx} />{@track.key}
      </div>
      <div :if={!@crate} class="c-who"><.avatar user={Present.owner(@track, @ctx)} /></div>
      <div :if={@crate} class="c-who">
        <.avatar
          user={Present.owner(%{owner_id: @added_by || @track.owner_id}, @ctx)}
          title={
            if @added_by,
              do:
                "Messo nella serata da #{Present.user_name(Present.owner(%{owner_id: @added_by}, @ctx))}",
              else: "Caricato da #{Present.user_name(Present.owner(@track, @ctx))}"
          }
        />
      </div>
      <div :if={!@crate} class="c-life">
        <span
          :if={@shared_access}
          class="life safe"
          title="Entrambi potete ascoltare e scaricare il brano"
        ><.ic name="crate" />In comune</span>
        <span :if={@track.scope != :shared && !@shared_access} class="life safe">Non scade</span>
        <span :if={@track.scope == :shared && !@track.in_set && @in_crate} class="life safe"><.ic name="crate" />In una serata</span>
        <.expiry :if={@deadline && !@in_crate} at={@deadline} class="life" />
      </div>
      <div class="acts">
        <button
          :if={@track.scope == :shared}
          class={["ib inset", @track.in_set && "on"]}
          data-inset={@track.id}
          aria-pressed={to_string(@track.in_set)}
          title="In set: non scade"
        >
          <.ic name="pin" /><span class="sr">In set</span>
        </button>
        <a class="ib" href={~p"/download/#{@track.id}"} data-dl title="Scarica"><.ic name="dl" /><span class="sr">Scarica {@track.title}</span></a>
        <button class="ib" data-menu={@menu} aria-haspopup="menu" aria-expanded="false" title="Altro"><.ic name="more" /><span class="sr">Altre azioni</span></button>
        <button
          :if={@crate}
          class="ib grip"
          data-grip={@track.id}
          aria-label={"Sposta #{@track.title}. Frecce su e giù"}
        ><.ic name="grip" /></button>
      </div>
    </div>
    """
  end

  attr :tx, :any, required: true

  # Semaforo del passaggio dal brano prima: verde regge, giallo va gestito, rosso è un salto
  defp tx(assigns) do
    {level, text, _} = assigns.tx
    assigns = assign(assigns, level: level, text: text)

    ~H"""
    <span class={["txdot", "tx-#{@level}"]} title={"Dal brano prima: " <> @text} aria-hidden="true"></span>
    """
  end

  defp tx_word(:good), do: "regge"
  defp tx_word(:warn), do: "da gestire"
  defp tx_word(:bad), do: "difficile"

  attr :at, :any, required: true
  attr :class, :string, required: true

  defp expiry(assigns) do
    ~H"""
    <time
      class={["expiry", @class, Lifecycle.hot?(@at) && "hot"]}
      datetime={DateTime.to_iso8601(@at)}
      title={Calendar.strftime(@at, "Scade il %d/%m/%Y alle %H:%M UTC")}
    >
      <span class="expiry-caption">Scade</span>
      <span class="num" data-expiry>{Calendar.strftime(@at, "%d/%m")}</span>
    </time>
    """
  end

  attr :title, :string, required: true
  slot :inner_block
  slot :action, doc: "pulsante sotto il testo (es. \"Carica un brano\")"

  def empty(assigns) do
    ~H"""
    <div class="empty">
      <h3>{@title}</h3>
      <p>{render_slot(@inner_block)}</p>
      <div :if={@action != []} class="row-b">{render_slot(@action)}</div>
    </div>
    """
  end

  def fmt(nil), do: ""

  def fmt(s) when is_integer(s),
    do: "#{div(s, 60)}:#{s |> rem(60) |> Integer.to_string() |> String.pad_leading(2, "0")}"

  @doc "Colore della tonalità sulla ruota Camelot (come nel prototipo)."
  def key_color(key) do
    case Regex.run(~r/^(\d{1,2})([AB])$/, key || "") do
      [_, n, ab] ->
        hue = rem((String.to_integer(n) - 1) * 30 + 150, 360)
        "hsl(#{hue} 80% #{if ab == "A", do: 70, else: 80}%)"

      _ ->
        "var(--ink-3)"
    end
  end
end
