defmodule A2N.Notify do
  @moduledoc "Notifiche push: proposte nuove e brani che scadono entro 24 ore."

  def proposal(track, from, to) do
    name = display_name(from)
    note = if track.note && track.note != "", do: " · “#{track.note}”", else: ""

    enqueue(to.id, %{
      title: "#{name} ti ha proposto un brano",
      body: "#{track.title}#{if track.artist, do: " — " <> track.artist, else: ""}#{note}",
      url: "/proposte",
      tag: "proposta-#{track.id}"
    })
  end

  def expiring(user_id, tracks) do
    {title, body} =
      case tracks do
        [t] -> {"“#{t.title}” scade entro 24 ore", "Scaricalo o mettilo in set per tenerlo."}
        many -> {"#{length(many)} brani scadono entro 24 ore", "Scaricali o mettili in set per tenerli."}
      end

    enqueue(user_id, %{title: title, body: body, url: "/", tag: "scadenze"})
  end

  defp enqueue(user_id, payload) do
    %{user_id: user_id, payload: payload}
    |> A2N.Workers.Push.new()
    |> Oban.insert()
  end

  def display_name(%{name: name}) when is_binary(name) and name != "", do: name
  def display_name(%{email: email}), do: email |> to_string() |> String.split("@") |> hd() |> String.capitalize()
  def display_name(_), do: "Qualcuno"
end
