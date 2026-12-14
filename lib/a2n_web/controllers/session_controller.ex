defmodule A2NWeb.SessionController do
  @moduledoc """
  Pagina di accesso con la foto del duo e il marchio (brand book, tavola 05).
  Il modulo manda email e password alla rotta di AshAuthentication (`/auth/user/password/sign_in`).
  Non c'è registrazione: gli account dei due DJ si creano con `mix a2n.dj`.
  """
  use A2NWeb, :controller

  def new(conn, _params) do
    if conn.assigns[:current_user] do
      redirect(conn, to: ~p"/")
    else
      conn
      |> render(:new, page_title: "Accedi", error: Phoenix.Flash.get(conn.assigns.flash, :error))
    end
  end
end

defmodule A2NWeb.SessionHTML do
  use A2NWeb, :html
  import A2NWeb.A2NComponents

  def new(assigns) do
    ~H"""
    <main class="auth">
      <div class="box">
        <.mark />
        <h1>Bentornato</h1>
        <p>La libreria di Nicolò e Andrea.</p>
        <form action={~p"/auth/user/password/sign_in"} method="post">
          <input type="hidden" name="_csrf_token" value={Plug.CSRFProtection.get_csrf_token()} />
          <label for="email">Email</label>
          <input
            id="email"
            name="user[email]"
            type="email"
            autocomplete="username"
            required
            autofocus
          />
          <label for="password">Password</label>
          <input
            id="password"
            name="user[password]"
            type="password"
            autocomplete="current-password"
            required
          />
          <p :if={@error} class="err">Email o password non corrette.</p>
          <button class="cta" type="submit">Accedi</button>
        </form>
      </div>
    </main>
    """
  end
end
