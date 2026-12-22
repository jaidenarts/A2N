defmodule A2NWeb.CrateCoverTest do
  @moduledoc "Immagine della serata: si cambia dalla pagina, si vede solo se si vede la serata, si toglie."
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library

  # Un JPEG minuscolo (basta che sia un'immagine valida come dati)
  @jpg Base.decode64!(
         "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="
       )

  test "scegli l'immagine: si salva, si vede, la toglie", %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    {:ok, crate} = Library.create_crate("Sabato", %{scope: :shared}, actor: nico)

    {:ok, view, html} = conn |> log_in(nico) |> live("/crate/#{crate.id}")
    assert html =~ ~s(id="strip")
    refute has_element?(view, "#strip.picked")

    data = "data:image/jpeg;base64," <> Base.encode64(@jpg)
    render_hook(view, "crate_cover", %{"id" => crate.id, "data" => data})

    {:ok, saved} = Ash.get(A2N.Library.Crate, crate.id, actor: nico)
    assert is_binary(saved.cover_key) and String.starts_with?(saved.cover_key, "covers/")

    # La foto scelta prende il posto della fila di copertine (la pagina si ricarica quando arriva l'avviso)
    send(view.pid, :a2n_reload)
    assert has_element?(view, "#strip.picked img.chosen[src^='/crate-cover/#{crate.id}']")
    url = A2NWeb.Present.crate_cover_url(saved)
    assert url =~ ~r{^/crate-cover/#{crate.id}\?v=\d+$}

    # Serata condivisa: anche l'altro la vede, con la stessa cache lunga delle copertine
    res = build_conn() |> log_in(andrea) |> get("/crate-cover/#{crate.id}")
    assert response(res, 200) == @jpg
    assert get_resp_header(res, "cache-control") == ["private, max-age=31536000, immutable"]

    render_hook(view, "crate_cover_clear", %{"id" => crate.id})
    {:ok, cleared} = Ash.get(A2N.Library.Crate, crate.id, actor: nico)
    assert cleared.cover_key == nil
    assert build_conn() |> log_in(nico) |> get("/crate-cover/#{crate.id}") |> response(404)
  end

  test "serata solo tua: l'altro non vede l'immagine e non può cambiarla", %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    {:ok, crate} = Library.create_crate("Privata", %{scope: :personal}, actor: nico)
    :ok = A2N.Storage.put_binary("covers/serata-prova.jpg", @jpg, "image/jpeg")

    {:ok, _} =
      Ash.update(crate, %{cover_key: "covers/serata-prova.jpg"},
        action: :set_cover,
        actor: nico
      )

    assert conn |> log_in(andrea) |> get("/crate-cover/#{crate.id}") |> response(404)
    assert build_conn() |> log_in(nico) |> get("/crate-cover/#{crate.id}") |> response(200)

    assert {:error, _} =
             Ash.update(crate, %{cover_key: nil}, action: :set_cover, actor: andrea)
  end

  test "un file che non è JPEG o PNG non si salva" do
    assert A2NWeb.Uploads.store_image("data:image/svg+xml;base64," <> Base.encode64("<svg/>")) ==
             nil
  end
end
