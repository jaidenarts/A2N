defmodule A2NWeb.AccessTest do
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures

  test "senza accesso si finisce sulla pagina di entrata", %{conn: conn} do
    assert conn |> get(~p"/") |> redirected_to() =~ "/sign-in"
  end

  test "senza accesso niente download né file", %{conn: conn} do
    assert conn |> get("/download/#{Ecto.UUID.generate()}") |> redirected_to() =~ "/sign-in"
    assert build_conn() |> get("/files/token-finto") |> redirected_to() =~ "/sign-in"
  end

  test "la pagina di entrata si apre", %{conn: conn} do
    assert conn |> get(~p"/sign-in") |> html_response(200) =~ "password"
  end

  test "il precaricamento del browser non conta come download", %{conn: conn} do
    nico = dj("Nico")
    t = track(nico, :shared)

    conn =
      conn
      |> log_in(nico)
      |> put_req_header("sec-purpose", "prefetch")
      |> get("/download/#{t.id}")

    assert conn.status == 204
    assert {:ok, %{downloads_count: 0}} = Ash.get(A2N.Library.Track, t.id, actor: nico)
  end

  test "il download di un brano privato resta vietato e non viene contato", %{conn: conn} do
    owner = dj("Nico")
    other = dj("Andrea")
    t = track(owner, :personal)
    assert conn |> log_in(other) |> get("/download/#{t.id}") |> response(404)
    assert %{downloads_count: 0} = Ash.get!(A2N.Library.Track, t.id, actor: owner)
  end

  test "un download vero conta e allunga la vita del brano", %{conn: conn} do
    nico = dj("Nico")
    t = track(nico, :shared)

    conn = conn |> log_in(nico) |> get("/download/#{t.id}")
    assert conn.status == 302
    {:ok, after_dl} = Ash.get(A2N.Library.Track, t.id, actor: nico)
    assert after_dl.downloads_count == 1
    assert DateTime.diff(after_dl.expires_at, DateTime.utc_now(), :day) >= 20
  end

  test "con l'accesso la libreria si apre", %{conn: conn} do
    nico = dj("Nico")
    track(nico, :shared, %{title: "Brano visibile"})

    assert conn |> log_in(nico) |> get(~p"/") |> html_response(200) =~ "Brano visibile"
  end
end
