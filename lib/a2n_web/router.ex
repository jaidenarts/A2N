defmodule A2NWeb.Router do
  use A2NWeb, :router
  use AshAuthentication.Phoenix.Router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_live_flash
    plug :put_root_layout, html: {A2NWeb.Layouts, :root}
    plug :protect_from_forgery
    plug :put_secure_browser_headers
    plug A2NWeb.Security
    plug A2NWeb.Security.LoginThrottle
    plug :load_from_session
  end

  pipeline :require_user do
    plug A2NWeb.Security.RequireUser
  end

  # Accesso: pagina nostra, invio a AshAuthentication. Niente registrazione né reset dal sito.
  scope "/", A2NWeb do
    pipe_through :browser

    get "/sign-in", SessionController, :new
    delete "/sign-out", AuthController, :sign_out
    auth_routes AuthController, A2N.Accounts.User, path: "/auth"
  end

  scope "/", A2NWeb do
    pipe_through [:browser, :require_user]

    get "/download/:id", DownloadController, :show
    get "/files/:token", FileController, :show
    get "/crate/:id/playlist.m3u8", ExportController, :m3u
    get "/crate/:id/export.zip", ExportController, :zip
    get "/cover/:id", CoverController, :show
    get "/crate-cover/:id", CoverController, :crate
  end

  scope "/", A2NWeb do
    pipe_through :browser

    # Sentry.LiveViewHook per primo: gli errori nelle pagine arrivano con vista, evento e parametri
    ash_authentication_live_session :app,
      on_mount: [Sentry.LiveViewHook, {A2NWeb.LiveUserAuth, :live_user_required}, A2NWeb.Nav] do
      live "/", LibraryLive, :index
      live "/proposte", ProposalsLive, :index
      live "/personale", PersonalLive, :index
      live "/carica", UploadLive, :index
      live "/crate", CratesLive, :index
      live "/crate/:id", CrateLive, :show
      live "/cestino", TrashLive, :index
    end
  end
end
