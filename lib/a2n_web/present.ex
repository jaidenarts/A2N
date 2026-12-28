defmodule A2NWeb.Present do
  @moduledoc "Trasforma i dati per l'interfaccia: JSON per il lettore e i menu, titoli, copertine, date."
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

  @doc """
  I dati del brano per il lettore e i menu (`data-track`).

  Con `url: true` porta anche l'indirizzo firmato del file: serve alle prime righe, che si toccano
  appena la pagina si vede. Senza, il brano aspetta che la pagina si colleghi e lo chieda (a freddo
  in 4G fino a un secondo). Per tutte peserebbe: mezzo KB a riga che non si comprime.
  """
  def track_json(track, ctx, opts \\ []), do: track |> track_map(ctx, opts) |> Jason.encode!()

  @doc "Gli stessi dati come mappa: servono anche alle risposte del server (es. i mixabili)."
  def track_map(track, ctx, opts \\ []) do
    owner = owner(track, ctx)

    map = %{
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
      fp: if(is_nil(cover_url(track)), do: fallback_pos(track)),
      cue: cue(track),
      note:
        if(track.scope == :proposal || Map.get(track, :proposal_state) == :accepted,
          do: Map.get(track, :note)
        ),
      by: user_name(owner),
      who: user_color(owner),
      dl: Map.get(track, :downloads_count) || 0,
      size: Map.get(track, :size_bytes),
      added: ago(Map.get(track, :shared_at) || Map.get(track, :inserted_at)),
      expiresAt: Map.get(track, :expires_at),
      mine:
        not is_nil(Map.get(track, :owner_id)) and
          Map.get(Map.get(ctx, :me) || %{}, :id) == Map.get(track, :owner_id)
    }

    if opts[:url] && Map.get(track, :file_key),
      do:
        Map.merge(map, %{
          url: Storage.url(Storage.play_key(track), stable: true),
          urlAt: Storage.window_start()
        }),
      else: map
  end

  @doc """
  Il titolo in due parti: il nome, e la versione fra parentesi o dopo il trattino, che si legge ma pesa meno.
  Il BPM scritto nel titolo si toglie se c'è già fra i dati. Uguale a `titleHtml` in ui.js.
  """
  def split_title(%{title: title, bpm: bpm}) do
    short =
      if bpm, do: title |> String.replace(~r/\s*\(?\b\d{2,3}\s?bpm\)?/i, "") |> String.trim()

    title = if short in [nil, ""], do: title, else: short

    case Regex.run(~r/^(.+?)\s+((?:\(|\[|- ).*)$/u, title) do
      [_, name, version] -> {name, version}
      _ -> {title, nil}
    end
  end

  def artist(%{artist: artist}) when is_binary(artist) and artist != "", do: artist
  def artist(_), do: "Artista non scritto"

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
      thumb: cover_url(track, :thumb),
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

  @doc "Oggi in Italia."
  def today, do: DateTime.utc_now() |> rome() |> DateTime.to_date()

  # L'ora italiana senza un archivio dei fusi: +1, e +2 dall'ultima domenica di marzo all'ultima di ottobre (cambia alle 01:00 UTC)
  defp rome(%DateTime{} = at) do
    summer? =
      DateTime.compare(at, last_sunday(at.year, 3)) != :lt and
        DateTime.compare(at, last_sunday(at.year, 10)) == :lt

    DateTime.add(at, if(summer?, do: 7200, else: 3600))
  end

  defp last_sunday(year, month) do
    last = Date.new!(year, month, 31)
    DateTime.new!(Date.add(last, -rem(Date.day_of_week(last), 7)), ~T[01:00:00])
  end

  @doc """
  Quando scade un brano, con le stesse parole che poi usa il browser (assets/js/a2n/expiry.js, con la sua ora): se sono già
  uguali il testo non cambia sotto gli occhi.
  """
  def expiry_label(%DateTime{} = at, now \\ DateTime.utc_now()) do
    left = DateTime.diff(at, now, :second)
    {day, time} = {DateTime.to_date(rome(at)), Calendar.strftime(rome(at), "%H:%M")}

    case Date.diff(day, DateTime.to_date(rome(now))) do
      _ when left <= 0 -> "scaduto"
      _ when left <= 3600 -> "scade tra #{ceil(left / 60)} min"
      0 -> "scade oggi #{time}"
      1 when left <= 86_400 -> "scade domani #{time}"
      1 -> "scade domani"
      _ -> "scade #{day.day} #{Enum.at(@months, day.month - 1)}"
    end
  end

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
