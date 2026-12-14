defmodule A2NWeb.UploadLiveTest do
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest
  alias A2N.Library.Queries
  alias A2NWeb.Uploads

  test "la scelta personale è già attiva e i dati tardivi completano solo i campi vuoti", %{
    conn: conn
  } do
    me = dj("Nico")
    dj("Andrea")
    {:ok, view, _} = conn |> log_in(me) |> live("/carica?dest=personal")
    assert has_element?(view, "#dest [aria-checked=true][phx-value-dest=personal]")

    data = %{name: "Duo - Nuovo.mp3", type: "audio/mpeg", content: "ID3audio"}
    key = "#{data.name}|#{byte_size(data.content)}"

    render_hook(view, "meta", %{
      "key" => key,
      "title" => "Nuovo",
      "artist" => "Duo",
      "artist_tag" => true,
      "analysis" => 1
    })

    upload = file_input(view, "#upload-form", :audio, [data])
    render_upload(upload, data.name)
    assert has_element?(view, "#files .fields small", "nome file")
    assert has_element?(view, "#files .fields small", "tag")
    assert has_element?(view, "#files .fields small", "mancante")
    assert has_element?(view, "#files .cover.fb")

    view |> form("#upload-form") |> render_submit()
    assert [track] = Queries.mine(me)
    assert track.scope == :personal
    assert track.title == "Nuovo"
    assert is_nil(track.key)
    assert {:ok, _} = Ash.update(track, %{bpm: 124}, action: :edit_meta, actor: me)

    shape = %{
      "key" => key,
      "bpm" => 130,
      "tonality" => "9A",
      "duration" => 263,
      "peaks" => [18, 68]
    }

    render_hook(view, "meta_shape", Map.put(shape, "analysis", 2))
    assert [unchanged] = Queries.mine(me)
    assert is_nil(unchanged.key)
    render_hook(view, "meta_shape", Map.put(shape, "analysis", 1))
    assert [saved] = Queries.mine(me)
    assert saved.key == "9A"
    assert saved.bpm == 124
    assert saved.duration_s == 263
    assert saved.peaks == [18, 68]
  end

  test "un tag e un campo svuotato a mano hanno precedenza sulla stima" do
    entry = %{client_name: "Duo.wav", client_size: 52}
    key = Uploads.key(entry)

    socket =
      %Phoenix.LiveView.Socket{}
      |> Phoenix.Component.assign(:metas, %{})
      |> Uploads.put_meta(%{"key" => key, "bpm" => 126, "tonality" => "2A"})
      |> Uploads.put_field(entry, "tonality", "")
      |> Uploads.put_shape(%{"key" => key, "tonality" => "8A", "bpm" => 121})

    meta = Uploads.meta(socket, entry)
    assert meta["bpm"] == 126
    assert meta["sources"]["bpm"] == "tag"
    assert meta["tonality"] == ""
    assert meta["sources"]["tonality"] == "manual"
  end
end
