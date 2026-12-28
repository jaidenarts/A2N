defmodule A2NWeb.Layouts do
  @moduledoc """
  Il guscio di A2N: barra laterale sul computer (marchio, sezioni, serate, profilo), schede in basso sul
  telefono. Il lettore vive nel layout principale (root) per non fermarsi quando si cambia pagina.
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

  slot :inner_block, required: true

  def app(assigns) do
    upload_to = if assigns.active == "personale", do: ~p"/carica?dest=personal", else: ~p"/carica"
    assigns = assign(assigns, :upload_to, upload_to)

    ~H"""
    <div
      class="app"
      id="app"
      phx-hook="Page"
      data-view={@active}
      data-crates={@nav.crates_json}
      data-other={A2NWeb.LibraryLive.other_name(@ctx, @current_user)}
    >
      <aside class="side" id="side" aria-label="Sezioni e serate">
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
        <h4><.link navigate={~p"/crate"}>Serate</.link></h4>
        <div class="crates">
          <.link
            :for={c <- @nav.crates}
            navigate={~p"/crate/#{c.id}"}
            class={@active == "crate-#{c.id}" && "on"}
            aria-current={@active == "crate-#{c.id}" && "page"}
            data-crate-link={c.id}
          >
            <.crate_cover crate={c} /><span class="tt">{c.name}</span><span class="dt num">{c.items_count}</span>
          </.link>
          <button type="button" data-newcrate><.ic name="plus" /><span>Nuova serata</span></button>
        </div>
        <div class="me">
          <.avatar user={A2NWeb.Present.owner(%{owner_id: @current_user.id}, @ctx)} />
          <div class="tx">
            <p class="tt">{A2NWeb.Present.user_name(@current_user)}</p>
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
            class="ib"
            data-profile
            data-name={A2NWeb.Present.user_name(@current_user)}
            aria-label="Profilo"
            title="Profilo"
          >
            <.ic name="gear" />
          </button>
          <.link href={~p"/sign-out"} method="delete" class="ib" aria-label="Esci" title="Esci">
            <.ic name="signout" />
          </.link>
        </div>
      </aside>
      <main class="main" id="main">
        <div id="view">{render_slot(@inner_block)}</div>
      </main>
      <div class="edge m-only" aria-hidden="true"></div>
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
      <.tab to={@upload_to} id="carica" active={@active} icon="up" label="Carica" />
      <.tab to={~p"/personale"} id="personale" active={@active} icon="user" label="Mia lista" />
      <.tab to={~p"/crate"} id="crate" active={@active} icon="crate" label="Serate" />
    </nav>
    <.flash_toasts flash={@flash} />
    """
  end

  attr :crate, :map, required: true

  # Nella barra laterale una serata è la sua foto, o la copertina del primo brano
  defp crate_cover(assigns) do
    assigns = assign(assigns, :photo, A2NWeb.Present.crate_cover_url(assigns.crate))

    ~H"""
    <span :if={@photo} class="cover"><img src={@photo} alt="" loading="lazy" decoding="async" /></span>
    <.cover :if={!@photo} track={first_track(@crate)} />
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
      <.ic name={@icon} class="o" /><.ic name={@icon <> "-on"} class="f" /><span>{@label}</span>
      <span :if={(@badge || 0) > 0} class="badge num">{@badge}</span>
      <span :if={@count} class="dt num">{@count}</span>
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
      <.ic name={@icon} class="o" /><.ic name={@icon <> "-on"} class="f" /><span class="lb">{@label}</span><span
        :if={(@badge || 0) > 0}
        class="badge num"
      >{@badge}<span class="sr"> da decidere</span></span>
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
