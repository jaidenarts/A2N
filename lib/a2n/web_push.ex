defmodule A2N.WebPush do
  @moduledoc """
  Invio di notifiche Web Push senza servizi esterni.

  Cifratura del contenuto: RFC 8291 (aes128gcm). Identificazione del server: VAPID, RFC 8292.
  Le chiavi VAPID si generano una volta con `mix a2n.gen.vapid` e vanno nei secret di Fly.

  Su iPhone le notifiche arrivano solo se A2N è installata nella schermata Home.
  """
  require Logger

  @record_size 4096

  @doc "Chiave pubblica VAPID (base64url) da passare al browser."
  def public_key, do: config(:public_key)

  def configured?, do: is_binary(config(:public_key)) and is_binary(config(:private_key))

  @doc """
  Invia `payload` (mappa, diventa JSON) a una sottoscrizione.
  Ritorna `:ok`, `{:error, :gone}` se il dispositivo non esiste più, o `{:error, motivo}`.
  """
  def send(%{endpoint: endpoint, p256dh: p256dh, auth: auth}, payload) when is_map(payload) do
    if configured?() do
      body = encrypt(Jason.encode!(payload), b64d(p256dh), b64d(auth))

      headers = [
        {"content-encoding", "aes128gcm"},
        {"content-type", "application/octet-stream"},
        {"ttl", "86400"},
        {"urgency", "normal"},
        {"authorization", vapid_header(endpoint)}
      ]

      case Req.post(endpoint, body: body, headers: headers, retry: false, receive_timeout: 15_000) do
        {:ok, %{status: status}} when status in 200..299 -> :ok
        {:ok, %{status: status}} when status in [404, 410] -> {:error, :gone}
        {:ok, %{status: status, body: body}} -> {:error, {status, body}}
        {:error, reason} -> {:error, reason}
      end
    else
      Logger.info("Web Push non configurato: notifica saltata")
      :ok
    end
  end

  @doc false
  def encrypt(plaintext, ua_public, auth_secret) do
    {as_public, as_private} = :crypto.generate_key(:ecdh, :prime256v1)
    shared = :crypto.compute_key(:ecdh, ua_public, as_private, :prime256v1)
    salt = :crypto.strong_rand_bytes(16)

    prk_key = hmac(auth_secret, shared)
    ikm = hmac(prk_key, "WebPush: info" <> <<0>> <> ua_public <> as_public <> <<1>>)
    prk = hmac(salt, ikm)
    <<cek::binary-size(16), _::binary>> = hmac(prk, "Content-Encoding: aes128gcm" <> <<0, 1>>)
    <<nonce::binary-size(12), _::binary>> = hmac(prk, "Content-Encoding: nonce" <> <<0, 1>>)

    {ciphertext, tag} =
      :crypto.crypto_one_time_aead(:aes_128_gcm, cek, nonce, plaintext <> <<2>>, <<>>, true)

    salt <>
      <<@record_size::unsigned-big-32, byte_size(as_public)::8>> <> as_public <> ciphertext <> tag
  end

  defp vapid_header(endpoint) do
    uri = URI.parse(endpoint)
    audience = "#{uri.scheme}://#{uri.host}"
    exp = System.system_time(:second) + 12 * 3600
    header = b64e(Jason.encode!(%{typ: "JWT", alg: "ES256"}))

    claims =
      b64e(
        Jason.encode!(%{
          aud: audience,
          exp: exp,
          sub: config(:subject) || "mailto:a2n@example.com"
        })
      )

    signing_input = header <> "." <> claims

    der = :crypto.sign(:ecdsa, :sha256, signing_input, [b64d(config(:private_key)), :prime256v1])
    {:"ECDSA-Sig-Value", r, s} = :public_key.der_decode(:"ECDSA-Sig-Value", der)
    signature = pad32(:binary.encode_unsigned(r)) <> pad32(:binary.encode_unsigned(s))

    "vapid t=#{signing_input}.#{b64e(signature)}, k=#{config(:public_key)}"
  end

  @doc "Nuova coppia di chiavi VAPID in base64url: {pubblica, privata}."
  def generate_keys do
    {public, private} = :crypto.generate_key(:ecdh, :prime256v1)
    {b64e(public), b64e(private)}
  end

  defp pad32(bin) when byte_size(bin) < 32, do: :binary.copy(<<0>>, 32 - byte_size(bin)) <> bin
  defp pad32(bin), do: bin
  defp hmac(key, data), do: :crypto.mac(:hmac, :sha256, key, data)
  defp b64e(bin), do: Base.url_encode64(bin, padding: false)
  defp b64d(str), do: str |> String.trim_trailing("=") |> Base.url_decode64!(padding: false)
  defp config(key), do: Application.get_env(:a2n, __MODULE__, [])[key]
end
