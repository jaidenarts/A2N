defmodule A2NWeb.ProfileTest do
  @moduledoc """
  Il profilo: nome e password si salvano ognuno per conto suo e il server risponde al browser, che tiene aperta la finestra
  e scrive l'errore sotto il campo giusto.
  """
  use A2NWeb.ConnCase, async: false
  import A2N.Fixtures
  import Phoenix.LiveViewTest

  # Quella con cui A2N.Fixtures crea gli utenti
  @password "password-lunga-di-prova"

  setup %{conn: conn} do
    nico = dj("Nico")
    andrea = dj("Andrea")
    {:ok, view, _html} = conn |> log_in(nico) |> live("/")
    %{nico: nico, andrea: andrea, view: view}
  end

  describe "nome" do
    test "si salva senza spazi attorno e cambia nella pagina", %{view: view, nico: nico} do
      render_hook(view, "save_name", %{"name" => "  Nicolò "})
      assert_reply(view, %{ok: true, name: "Nicolò"})
      assert_push_event(view, "toast", %{msg: "Nome salvato"})
      assert reloaded(nico).name == "Nicolò"
      assert has_element?(view, "#side [data-profile][data-name='Nicolò']")
    end

    test "vuoto o oltre i 30 caratteri: l'errore torna al campo e il nome resta", ctx do
      render_hook(ctx.view, "save_name", %{"name" => "   "})
      assert_reply(ctx.view, %{ok: false, errors: %{name: "Scrivi un nome."}})

      render_hook(ctx.view, "save_name", %{"name" => String.duplicate("a", 31)})
      assert_reply(ctx.view, %{ok: false, errors: %{name: "Al massimo 30 caratteri."}})

      assert reloaded(ctx.nico).name == "Nico"
    end
  end

  describe "password" do
    test "con quella attuale giusta cambia", %{view: view, nico: nico} do
      render_hook(view, "save_password", %{"current" => @password, "new" => "sabato-al-molo"})
      assert_reply(view, %{ok: true})
      assert_push_event(view, "toast", %{msg: "Password cambiata"})
      assert Bcrypt.verify_pass("sabato-al-molo", reloaded(nico).hashed_password)
    end

    test "attuale sbagliata: errore sotto quel campo, la password resta", ctx do
      render_hook(ctx.view, "save_password", %{
        "current" => "sbagliata",
        "new" => "sabato-al-molo"
      })

      assert_reply(ctx.view, %{ok: false, errors: errors})
      assert errors == %{current: "Non è la password giusta. Riprova."}
      assert Bcrypt.verify_pass(@password, reloaded(ctx.nico).hashed_password)
    end

    test "nuova troppo corta: dice quanti caratteri mancano", %{view: view, nico: nico} do
      render_hook(view, "save_password", %{"current" => @password, "new" => "sabato"})
      assert_reply(view, %{ok: false, errors: errors})
      assert errors == %{new: "Troppo corta: mancano 4 caratteri."}

      render_hook(view, "save_password", %{"current" => @password, "new" => "sabatoser"})
      assert_reply(view, %{ok: false, errors: %{new: "Troppo corta: manca 1 carattere."}})

      assert Bcrypt.verify_pass(@password, reloaded(nico).hashed_password)
    end

    test "campi vuoti: un errore per ognuno, insieme", %{view: view} do
      render_hook(view, "save_password", %{"current" => "", "new" => ""})
      assert_reply(view, %{ok: false, errors: errors})

      assert errors == %{
               current: "Scrivi la password che usi adesso.",
               new: "Scrivi la nuova password, almeno 10 caratteri."
             }
    end
  end

  test "lo spazio usato ha sempre una riga per ognuno dei due, la tua per prima", ctx do
    # Andrea occupa di più, Nico niente: prima chi non aveva brani spariva dall'elenco
    track(ctx.andrea, :shared, %{size_bytes: 5000})
    render_hook(ctx.view, "storage_usage", %{})
    assert_reply(ctx.view, %{people: people})

    assert [
             %{name: "Nico", me: true, bytes: 0, count: 0},
             %{name: "Andrea", me: false, bytes: 5000, count: 1}
           ] = people
  end

  defp reloaded(user), do: Ash.get!(A2N.Accounts.User, user.id, authorize?: false)
end
