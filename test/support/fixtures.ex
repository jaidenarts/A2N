defmodule A2N.Fixtures do
  @moduledoc "Utenti e brani per i test."
  alias A2N.Library

  @password "password-lunga-di-prova"

  def dj(name) do
    email = "#{String.downcase(name)}-#{System.unique_integer([:positive])}@test.a2n"
    {:ok, user} = A2N.Release.create_dj(email, name, @password)
    user
  end

  @doc "Entra come `user` (come dalla pagina di entrata: token salvato nella sessione)."
  def log_in(conn, user) do
    {:ok, signed_in} =
      A2N.Accounts.User
      |> Ash.Query.for_read(:sign_in_with_password, %{
        email: to_string(user.email),
        password: @password
      })
      |> Ash.read_one(authorize?: false)

    conn
    |> Phoenix.ConnTest.init_test_session(%{})
    |> AshAuthentication.Plug.Helpers.store_in_session(signed_in)
  end

  def track(user, destination, attrs \\ %{}) do
    title = Map.get(attrs, :title, "Brano #{System.unique_integer([:positive])}")

    %{
      title: title,
      file_key: "audio/#{title}.mp3",
      file_name: "#{title}.mp3",
      size_bytes: 1000,
      destination: destination
    }
    |> Map.merge(attrs)
    |> Library.upload_track!(actor: user)
  end
end
