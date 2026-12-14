defmodule A2N.Notify do
  @moduledoc "Notifiche push: proposte nuove e brani che scadono entro 24 ore."

  @types %{
    original: "Originale",
    edit: "Edit",
    remix: "Remix",
    mashup: "Mashup",
    bootleg: "Bootleg",
    tool: "Tool"
  }
  @plural %{
    original: "gli Originali",
    edit: "gli Edit",
    remix: "i Remix",
    mashup: "i Mashup",
    bootleg: "i Bootleg",
    tool: "Tool e acapella"
  }

  # Titolo corto (iOS ci aggiunge il nome dell'app) e nel testo: brano, poi tipo · BPM · tonalità,
  # poi il messaggio di chi propone, ognuno sulla sua riga.
  def proposal(track, from, to) do
    name = display_name(from)

    facts =
      [Map.get(@types, track.type), track.bpm && "#{track.bpm} BPM", track.key]
      |> Enum.reject(&is_nil/1)
      |> Enum.join(" · ")

    note = if track.note && String.trim(track.note) != "", do: "“#{String.trim(track.note)}”"

    enqueue(to.id, %{
      title: "#{name} ti propone un brano",
      body: [song(track), facts, note] |> Enum.reject(&(&1 in [nil, ""])) |> Enum.join("\n"),
      url: "/proposte",
      tag: "proposta-#{track.id}"
    })
  end

  @doc """
  A chi ha proposto: cosa ha deciso l'altro. Parte dopo 90 secondi e solo se la decisione è ancora
  quella (con "Annulla" si può cambiare idea, e non deve arrivare una notifica sbagliata).
  """
  def decision(track, by) do
    name = display_name(by)

    {title, last} =
      case track.proposal_state do
        :accepted ->
          {"#{name} ha accettato la tua proposta",
           "È in libreria, tra #{Map.get(@plural, track.type, "i brani")}."}

        _ ->
          {"#{name} ha passato la tua proposta", "Resta nella tua lista."}
      end

    %{
      user_id: track.owner_id,
      payload: %{
        title: title,
        body: song(track) <> "\n" <> last,
        url: "/proposte",
        tag: "decisione-#{track.id}"
      },
      only_if: %{
        track_id: track.id,
        state: to_string(track.proposal_state),
        decided_at: DateTime.to_iso8601(track.decided_at)
      }
    }
    |> A2N.Workers.Push.new(schedule_in: 90)
    |> Oban.insert()
  end

  defp song(track),
    do:
      "#{track.title}#{if track.artist && track.artist != "", do: " — " <> track.artist, else: ""}"

  def expiring(user_id, tracks) do
    {title, body} =
      case tracks do
        [t] ->
          {"“#{t.title}” scade entro 24 ore", "Scaricalo o mettilo in set per tenerlo."}

        many ->
          {"#{length(many)} brani scadono entro 24 ore",
           "Scaricali o mettili in set per tenerli."}
      end

    enqueue(user_id, %{title: title, body: body, url: "/", tag: "scadenze"})
  end

  defp enqueue(user_id, payload) do
    %{user_id: user_id, payload: payload}
    |> A2N.Workers.Push.new()
    |> Oban.insert()
  end

  def display_name(%{name: name}) when is_binary(name) and name != "", do: name

  def display_name(%{email: email}),
    do: email |> to_string() |> String.split("@") |> hd() |> String.capitalize()

  def display_name(_), do: "Qualcuno"
end
