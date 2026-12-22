defmodule A2NWeb.Present do
  @moduledoc "Trasforma i dati per l'interfaccia: JSON per il lettore e i menu, colori, copertine."
  alias A2N.Storage

  # Colori delle persone (brand book, tavola 07): arancio per il primo DJ, azzurro per il secondo
  @colors ["var(--nico)", "var(--andrea)"]

  @doc "Contesto della pagina: utenti, utente collegato, brani che stanno in una crate."
  def ctx(me, users, in_crates) do
    users_by_id =
      users
      |> Enum.with_index()
      |> Map.new(fn {u, i} ->
        {u.id, Map.put(Map.from_struct(u), :color, Enum.at(@colors, rem(i, 2)))}
      end)

    %{me: me, users: users_by_id, in_crates: in_crates}
  end

  def owner(track, ctx),
    do: Map.get(ctx.users, track.owner_id) || %{name: "?", email: "?", color: "var(--ink-3)"}

  def user_color(%{color: c}) when is_binary(c), do: c
  def user_color(_), do: "var(--ink-3)"
  def user_name(user), do: A2N.Notify.display_name(user)

  # Indirizzo fisso (cache del browser per sempre); cambia solo se cambia la copertina
  def cover_url(%{id: id, cover_key: key}) when is_binary(key) and key != "",
    do: "/cover/#{id}?v=#{:erlang.phash2(key)}"

  def cover_url(%{cover_key: key}) when is_binary(key) and key != "", do: Storage.url(key)
  def cover_url(_), do: nil

  @doc "La copertina alla misura giusta: `:thumb` per le righe, `:art` per il lettore (vedi CoverController)."
  def cover_url(%{id: id, thumb_key: key}, :thumb) when is_binary(key),
    do: "/cover/#{id}?s=s&v=#{:erlang.phash2(key)}"

  def cover_url(%{id: id, art_key: key}, :art) when is_binary(key),
    do: "/cover/#{id}?s=l&v=#{:erlang.phash2(key)}"

  def cover_url(track, _size), do: cover_url(track)

  @doc "Immagine scelta per la serata (stesso schema delle copertine: indirizzo fisso + ?v=)."
  def crate_cover_url(%{id: id, cover_key: key}) when is_binary(key) and key != "",
    do: "/crate-cover/#{id}?v=#{:erlang.phash2(key)}"

  def crate_cover_url(_), do: nil

  def fallback_pos(track) do
    x =
      to_string(Map.get(track, :id) || Map.get(track, :title) || "")
      |> String.to_charlist()
      |> Enum.reduce(7, fn c, acc -> rem(acc * 31 + c, 4_294_967_296) end)

    "#{15 + rem(x, 70)}% #{15 + rem(div(x, 128), 70)}%"
  end

  def peaks(%{peaks: [_ | _] = peaks}), do: peaks
  def peaks(_), do: []

  # A timed note survives the move from a proposal to the shared library.
  def cue(%{note: note, duration_s: duration}) when is_binary(note) do
    case Regex.run(~r/^(\d{1,3}):([0-5]\d)(?:\s|$)/, note) do
      [_, minutes, seconds] ->
        at = String.to_integer(minutes) * 60 + String.to_integer(seconds)
        if duration in [nil, 0] or at < duration, do: "#{minutes}:#{seconds}"

      _ ->
        nil
    end
  end

  def cue(_), do: nil

  @doc "Entrato in libreria (o caricato) nelle ultime 48 ore."
  def new?(t),
    do:
      DateTime.diff(DateTime.utc_now(), Map.get(t, :shared_at) || t.inserted_at, :second) <
        48 * 3600

  @doc "Posizioni di ogni brano nei tre ordinamenti (BPM, tonalità, titolo): il browser ordina da solo."
  def ranks(tracks) do
    pos = fn sorted -> sorted |> Enum.with_index() |> Map.new(fn {t, i} -> {t.id, i} end) end
    b = pos.(A2NWeb.LibraryLive.sort(tracks, "bpm"))
    k = pos.(A2NWeb.LibraryLive.sort(tracks, "key"))
    t = pos.(A2NWeb.LibraryLive.sort(tracks, "title"))
    Map.new(tracks, &{&1.id, {b[&1.id], k[&1.id], t[&1.id]}})
  end

  @doc "I dati del brano per il lettore e i menu (data-track)."
  def track_json(track, ctx), do: track |> track_map(ctx) |> Jason.encode!()

  @doc """
  Per le righe che hanno già l'onda nella loro tela (`data-peaks`): stessi dati senza l'onda,
  così ogni brano la porta una volta sola. Il browser la prende dalla tela quando serve.

  Con `url: true` porta anche l'indirizzo firmato del file: serve alle prime righe, che si toccano
  appena la pagina si vede. Senza, il brano aspetta che la pagina si colleghi e lo chieda (a freddo
  in 4G fino a un secondo). Per tutte peserebbe: mezzo KB a riga che non si comprime.
  """
  def track_json_light(track, ctx, opts \\ []) do
    drop = if opts[:url], do: [:peaks], else: [:peaks, :url, :urlAt]
    track |> track_map(ctx) |> Map.drop(drop) |> Jason.encode!()
  end

  @doc "L'onda compatta per l'attributo data-peaks: un byte per punto (0–100) in base64, un terzo del JSON."
  def peaks_attr(track) do
    track
    |> peaks()
    |> Enum.map(fn v -> v |> round() |> max(0) |> min(100) end)
    |> :erlang.list_to_binary()
    |> Base.encode64()
  end

  @doc "Gli stessi dati come mappa: servono anche alle risposte del server (es. i mixabili)."
  def track_map(track, ctx) do
    owner = owner(track, ctx)

    %{
      id: track.id,
      title: track.title,
      artist: track.artist,
      bpm: track.bpm,
      key: track.key,
      type: track.type,
      scope: track.scope,
      inSet: track.in_set,
      dur: track.duration_s,
      genre: track.genre,
      cover: cover_url(track),
      thumb: cover_url(track, :thumb),
      art: cover_url(track, :art),
      tint: Map.get(track, :tint),
      drop: track |> Map.get(:grid) |> A2N.Library.Shape.main_drop(),
      fp: fallback_pos(track),
      pal: palette(track),
      peaks: peaks(track),
      cue: cue(track),
      note:
        if(track.scope == :proposal || Map.get(track, :proposal_state) == :accepted,
          do: Map.get(track, :note)
        ),
      by: user_name(owner),
      byColor: user_color(owner),
      dl: Map.get(track, :downloads_count) || 0,
      size: Map.get(track, :size_bytes),
      added: ago(Map.get(track, :shared_at) || Map.get(track, :inserted_at)),
      expiresAt: Map.get(track, :expires_at),
      inCrate: MapSet.member?(Map.get(ctx, :in_crates, MapSet.new()), track.id),
      # Indirizzo del file già firmato: il brano parte al tocco senza chiedere niente al server
      url: if(Map.get(track, :file_key), do: Storage.url(Storage.play_key(track), stable: true)),
      urlAt: Storage.window_start(),
      mine:
        not is_nil(Map.get(track, :owner_id)) and
          Map.get(Map.get(ctx, :me) || %{}, :id) == Map.get(track, :owner_id)
    }
  end

  def palette(%{palette: [_, _, _ | _] = p}) do
    p = Enum.take(p, 3)
    if Enum.all?(p, &(is_binary(&1) and &1 =~ ~r/^#[0-9a-fA-F]{6}$/)), do: p, else: palette(nil)
  end

  def palette(_), do: ["#244be8", "#6d5bd0", "#4e7ce5"]

  @doc "Voci del menu ⋯ di un brano."
  def menu_json(track, ctx, crate) do
    mine? = track.scope == :personal and track.owner_id == ctx.me.id
    other = ctx.users |> Map.values() |> Enum.find(&(&1.id != ctx.me.id))

    items =
      [%{label: "Scarica", icon: "dl", href: "/download/#{track.id}"}] ++
        if(mine?,
          do: [
            %{label: "Metti in libreria", icon: "lib", event: "share"},
            %{label: "Proponi a " <> user_name(other || %{}), icon: "inbox", prompt: "propose"}
          ],
          else: []
        ) ++
        if(track.scope == :shared,
          do: [
            %{
              label: if(track.in_set, do: "Togli dal set", else: "Metti in set"),
              icon: "pin",
              event: "toggle_set"
            }
          ],
          else: []
        ) ++
        [
          %{label: "Modifica", icon: "edit", form: "meta"},
          %{label: "Aggiungi a una serata", icon: "crate", sub: "crate"}
        ] ++
        if(crate,
          do: [
            %{
              label: "Togli da questa serata",
              icon: "x",
              event: "remove_from_crate",
              value: %{id: track.id, crate_id: crate.id}
            }
          ],
          else: []
        ) ++
        ["-", %{label: "Elimina", icon: "trash", danger: true, confirm: "trash"}]

    Jason.encode!(items)
  end

  @doc "Elenco crate per il sottomenu \"Aggiungi a\"."
  def crates_json(crates) do
    crates
    |> Enum.map(fn c ->
      %{
        id: c.id,
        name: c.name,
        personal: c.scope == :personal,
        ids: Enum.map(c.items || [], & &1.track_id)
      }
    end)
    |> Jason.encode!()
  end

  @doc "Versione compatta per il selettore \"Aggiungi brani\"."
  def pick_item(track) do
    %{
      id: track.id,
      title: track.title,
      artist: track.artist,
      bpm: track.bpm,
      key: track.key,
      type: track.type,
      cover: cover_url(track, :thumb),
      fp: fallback_pos(track)
    }
  end

  def ago(%DateTime{} = at) do
    h = DateTime.diff(DateTime.utc_now(), at, :second) / 3600

    cond do
      h < 1 -> "adesso"
      h < 24 -> "#{floor(h)} h fa"
      true -> "#{floor(h / 24)} g fa"
    end
  end

  def ago(_), do: ""

  @days ~w(lun mar mer gio ven sab dom)
  @months ~w(gen feb mar apr mag giu lug ago set ott nov dic)

  @doc "Oggi in Italia. Senza database dei fusi: UTC+1, quindi d'estate sbaglia solo fra le 23 e mezzanotte."
  def today, do: DateTime.utc_now() |> DateTime.add(3600) |> DateTime.to_date()

  @doc "\"sab 20 dic\": il giorno della serata, corto."
  def crate_day(%Date{} = d),
    do: "#{Enum.at(@days, Date.day_of_week(d) - 1)} #{d.day} #{Enum.at(@months, d.month - 1)}"

  def crate_day(_), do: nil

  @doc "Quanto manca alla serata: \"stasera\", \"domani\", \"fra 5 giorni\" (fino a due settimane), \"passata\"."
  def crate_when(date, today \\ today())

  def crate_when(%Date{} = d, today) do
    case Date.diff(d, today) do
      0 -> "stasera"
      1 -> "domani"
      n when n in 2..13 -> "fra #{n} giorni"
      n when n < 0 -> "passata"
      _ -> nil
    end
  end

  def crate_when(_, _), do: nil

  @doc "Serate con una data da oggi in poi, la più vicina prima; poi tutte le altre nell'ordine di prima."
  def sort_crates(crates, today \\ today()) do
    {next, rest} = Enum.split_with(crates, &(&1.date && Date.compare(&1.date, today) != :lt))
    Enum.sort_by(next, & &1.date, Date) ++ rest
  end

  @pass_reasons [
    {:have_it, "Ce l’ho già", "ce l’ha già"},
    {:not_my_style, "Non fa per me", "non è il suo genere"},
    {:later, "Più avanti", "più avanti"}
  ]

  @doc "Motivi rapidi di \"Passa\": {valore, come lo dice chi passa, come lo legge chi ha proposto}."
  def pass_reasons, do: @pass_reasons

  def pass_reason_label(reason) do
    case List.keyfind(@pass_reasons, reason, 0) do
      {_, _, seen} -> seen
      nil -> nil
    end
  end
end
