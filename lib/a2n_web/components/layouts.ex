defmodule A2NWeb.Layouts do
  @moduledoc """
  Layout di A2N: barra laterale su desktop (marchio, sezioni, crate, spazio usato),
  schede in basso su telefono. Il lettore vive nel layout principale (root) per non fermarsi
  quando si cambia pagina.
  """
  use A2NWeb, :html
  import A2NWeb.A2NComponents

  embed_templates "layouts/*"

  attr :flash, :map, required: true
  attr :current_user, :map, required: true
  attr :nav, :map, required: true
  attr :ctx, :map, required: true

  attr :active, :string,
    required: true,
    doc: "libreria | proposte | personale | carica | crate | crate-<id>"

  attr :body_class, :string, default: nil
  slot :inner_block, required: true

  def app(assigns) do
    upload_to = if assigns.active == "personale", do: ~p"/carica?dest=personal", else: ~p"/carica"
    assigns = assign(assigns, :upload_to, upload_to)

    ~H"""
    <div
      class={["app", @body_class]}
      id="app"
      phx-hook="Page"
      data-view={@active}
      data-crates={@nav.crates_json}
      data-other={A2NWeb.LibraryLive.other_name(@ctx, @current_user)}
    >
      <aside class="side" id="side">
        <.link class="brand" navigate={~p"/"} aria-label="A2N, vai alla libreria"><.mark /></.link>
        <nav class="nav" aria-label="Sezioni">
          <.nav_link
            to={~p"/"}
            id="libreria"
            active={@active}
            icon="lib"
            label="Libreria"
            count={@nav.library}
          />
          <.nav_link
            to={~p"/proposte"}
            id="proposte"
            active={@active}
            icon="inbox"
            label="Proposte"
            badge={@nav.pending}
          />
          <.nav_link
            to={~p"/personale"}
            id="personale"
            active={@active}
            icon="user"
            label="La mia lista"
            count={@nav.mine}
          />
          <.nav_link to={@upload_to} id="carica" active={@active} icon="up" label="Carica" />
          <.nav_link
            :if={@nav.trash > 0 or @active == "cestino"}
            to={~p"/cestino"}
            id="cestino"
            active={@active}
            icon="trash"
            label="Cestino"
            count={@nav.trash}
          />
        </nav>
        <h4>Serate</h4>
        <div class="crates">
          <.link
            :for={c <- @nav.crates}
            navigate={~p"/crate/#{c.id}"}
            class={@active == "crate-#{c.id}" && "on"}
            data-crate-link={c.id}
          >
            <i>
              <.crate_cover :if={A2NWeb.Present.crate_cover_url(c)} crate={c} />
              <.cover :if={!A2NWeb.Present.crate_cover_url(c)} track={first_track(c)} tag="span" />
            </i><span>{c.name}</span><span class="count">{c.items_count}</span>
          </.link>
          <button type="button" data-newcrate><.ic name="plus" /><span>Nuova serata</span></button>
        </div>
        <div class="me">
          <.avatar user={A2NWeb.Present.owner(%{owner_id: @current_user.id}, @ctx)} size="" />
          <%!-- Nome e stato delle notifiche a sinistra, Profilo ed Esci come icone a destra: niente link sottolineati in pila --%>
          <div class="who">
            <b>{A2NWeb.Present.user_name(@current_user)}</b>
            <button
              :if={@nav.vapid}
              type="button"
              class="pushst"
              data-enablepush
              data-vapid={@nav.vapid}
            >Attiva notifiche</button>
          </div>
          <button
            type="button"
            class="meb"
            data-profile
            data-name={A2NWeb.Present.user_name(@current_user)}
            aria-label="Profilo"
            title="Profilo"
          >
            <.ic name="gear" />
          </button>
          <.link href={~p"/sign-out"} method="delete" class="meb" aria-label="Esci" title="Esci">
            <.ic name="signout" />
          </.link>
        </div>
      </aside>
      <main class="main" id="main">
        <div class="aura" aria-hidden="true">
          <div class="blob"></div><div class="grain"></div><div class="shade"></div>
        </div>
        <div id="view">{render_slot(@inner_block)}</div>
      </main>
    </div>
    <nav class="tabs" id="tabs" aria-label="Sezioni">
      <.tab to={~p"/"} id="libreria" active={@active} icon="lib" label="Libreria" />
      <.tab
        to={~p"/proposte"}
        id="proposte"
        active={@active}
        icon="inbox"
        label="Proposte"
        badge={@nav.pending}
      />
      <.link
        navigate={@upload_to}
        class={["plus", @active == "carica" && "on"]}
        aria-current={@active == "carica" && "page"}
      >
        <span class="pl"><.ic name="plus" /></span>Carica
      </.link>
      <.tab to={~p"/personale"} id="personale" active={@active} icon="user" label="Mia lista" />
      <.tab to={~p"/crate"} id="crate" active={@active} icon="crate" label="Serate" />
    </nav>
    <.flash_toasts flash={@flash} />
    """
  end

  attr :to, :string, required: true
  attr :id, :string, required: true
  attr :active, :string, required: true
  attr :icon, :string, required: true
  attr :label, :string, required: true
  attr :count, :integer, default: nil
  attr :badge, :integer, default: nil

  defp nav_link(assigns) do
    ~H"""
    <.link navigate={@to} class={@active == @id && "on"} aria-current={@active == @id && "page"}>
      <.ic name={@icon} class="o" /><.ic :if={@icon != "up"} name={@icon <> "-on"} class="f" /><span>{@label}</span>
      <span :if={@badge && @badge > 0} class="badge">{@badge}</span>
      <span :if={@count} class="count">{@count}</span>
    </.link>
    """
  end

  attr :to, :string, required: true
  attr :id, :string, required: true
  attr :active, :string, required: true
  attr :icon, :string, required: true
  attr :label, :string, required: true
  attr :badge, :integer, default: nil

  defp tab(assigns) do
    on =
      assigns.active == assigns.id or
        (assigns.id == "crate" and String.starts_with?(assigns.active, "crate"))

    assigns = assign(assigns, :on, on)

    ~H"""
    <.link navigate={@to} class={@on && "on"} aria-current={@on && "page"}>
      <span class="ic"><.ic name={@icon} class="o" /><.ic name={@icon <> "-on"} class="f" /></span>{@label}<span
        :if={@badge && @badge > 0}
        class="b"
      >{@badge}</span>
    </.link>
    """
  end

  attr :flash, :map, required: true

  def flash_toasts(assigns) do
    ~H"""
    <div class="flashes" aria-live="polite">
      <div
        :for={{kind, msg} <- @flash}
        :if={kind in ["info", "error"]}
        class={["toast", "flash-#{kind}"]}
        phx-click="lv:clear-flash"
        phx-value-key={kind}
      >
        {msg}
      </div>
    </div>
    """
  end

  defp first_track(crate) do
    case crate.items do
      [%{track: %{} = t} | _] -> t
      _ -> %{id: crate.id}
    end
  end
end
