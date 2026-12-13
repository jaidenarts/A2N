defmodule A2N.Library.Lifecycle do
  @moduledoc """
  Quando scade un brano condiviso.

    * 72 ore dall'ingresso in libreria per essere scaricato o messo "In set";
    * dopo il primo download, 21 giorni dall'ultimo uso (download o "In set");
    * "In set" e la presenza in una crate lo proteggono finché restano;
    * i brani personali e le proposte non scadono;
    * un brano scaduto passa 7 giorni nel cestino, poi il file viene cancellato.
  """

  @first_window 72 * 3600
  @idle_window 21 * 24 * 3600
  @warning 24 * 3600
  @trash_window 7 * 24 * 3600

  def first_window, do: @first_window
  def idle_window, do: @idle_window
  def warning_window, do: @warning
  def trash_window, do: @trash_window

  @doc "Data di scadenza, o nil se il brano non scade."
  def expires_at(attrs, in_crate?)

  def expires_at(%{trashed_at: trashed}, _) when not is_nil(trashed), do: nil
  def expires_at(%{scope: scope}, _) when scope != :shared, do: nil
  def expires_at(%{in_set: true}, _), do: nil
  def expires_at(_, true), do: nil

  def expires_at(%{shared_at: shared_at} = attrs, _) do
    shared_at = shared_at || DateTime.utc_now()
    first = DateTime.add(shared_at, @first_window, :second)

    case attrs[:downloads_count] || 0 do
      0 ->
        first

      _ ->
        idle = DateTime.add(attrs[:last_used_at] || shared_at, @idle_window, :second)
        if DateTime.compare(idle, first) == :gt, do: idle, else: first
    end
  end

  @doc "Etichetta breve del tempo residuo, come nel prototipo: \"5 h\", \"2 g 3 h\"."
  def left_label(nil), do: nil

  def left_label(%DateTime{} = at) do
    secs = DateTime.diff(at, DateTime.utc_now(), :second)

    cond do
      secs <= 0 ->
        "nel cestino"

      secs < 24 * 3600 ->
        "#{max(div(secs, 3600), 1)} h"

      true ->
        h = div(secs, 3600)
        "#{div(h, 24)} g #{rem(h, 24)} h"
    end
  end

  @doc "Quanto manca, da 0 a 1, per l'anello del tempo residuo."
  def left_fraction(nil, _), do: 1.0

  def left_fraction(%DateTime{} = at, downloads) do
    total = if (downloads || 0) > 0, do: @idle_window, else: @first_window
    secs = DateTime.diff(at, DateTime.utc_now(), :second)
    secs |> Kernel./(total) |> max(0.0) |> min(1.0)
  end

  def hot?(nil), do: false
  def hot?(%DateTime{} = at), do: DateTime.diff(at, DateTime.utc_now(), :second) < @warning
end
