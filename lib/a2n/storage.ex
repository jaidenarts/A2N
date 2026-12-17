defmodule A2N.Storage do
  @moduledoc """
  Dove stanno i file audio e le copertine.

    * In produzione: bucket privato Tigris (compatibile S3). Il browser carica direttamente
      nel bucket con un URL firmato e scarica con un URL firmato che dura pochi minuti.
    * In sviluppo, se il bucket non è configurato: cartella locale `priv/storage`, servita da
      `A2NWeb.FileController` con un token firmato che scade.
  """

  # Un'ora: un brano lungo si scarica a pezzi mentre suona, il link deve reggere fino alla fine
  @url_ttl 60 * 60

  def adapter, do: if(s3?(), do: :s3, else: :local)

  def s3?, do: is_binary(bucket()) and bucket() != ""

  def bucket, do: Application.get_env(:a2n, __MODULE__, [])[:bucket]

  @doc "Chiave nuova e non indovinabile per un file."
  def new_key(kind, filename) do
    ext = filename |> Path.extname() |> String.downcase() |> String.replace(~r/[^a-z0-9.]/, "")

    ext =
      if ext in [".mp3", ".wav", ".aif", ".aiff", ".flac", ".m4a", ".jpg", ".jpeg", ".png"],
        do: ext,
        else: ""

    "#{kind}/#{Ecto.UUID.generate()}#{ext}"
  end

  @doc "URL firmato per caricare (PUT) un file direttamente nel bucket."
  def presigned_put(key, content_type) do
    {:ok, url} =
      ExAws.S3.presigned_url(ExAws.Config.new(:s3), :put, bucket(), key,
        expires_in: @url_ttl,
        headers: [{"content-type", content_type}]
      )

    url
  end

  @doc """
  URL per ascoltare (`disposition: :inline`) o scaricare (`:attachment`) un file.
  `filename` è il nome che vede chi scarica, es. "Nova Kinetic - Midnight Pressure.mp3".
  """
  def url(key, opts \\ []) do
    disposition = Keyword.get(opts, :disposition, :inline)
    filename = Keyword.get(opts, :filename, Path.basename(key))
    # stable: firmato all'inizio della finestra di 20 minuti → stesso indirizzo per 20 minuti
    # (la pagina non cambia a ogni aggiornamento) e valido almeno altri 40
    signed_at = if opts[:stable], do: window_start(), else: System.system_time(:second)

    case adapter() do
      :s3 ->
        query =
          if disposition == :attachment,
            do: [{"response-content-disposition", content_disposition(filename)}],
            else: []

        {:ok, url} =
          ExAws.S3.presigned_url(ExAws.Config.new(:s3), :get, bucket(), key,
            expires_in: @url_ttl,
            query_params: query,
            start_datetime: signed_at |> DateTime.from_unix!() |> DateTime.to_naive()
          )

        url

      :local ->
        token =
          Phoenix.Token.sign(A2NWeb.Endpoint, "file", %{k: key, d: disposition, f: filename},
            signed_at: signed_at
          )

        "/files/#{token}"
    end
  end

  @window 20 * 60
  @doc "Inizio (secondi Unix) della finestra in cui sono firmati gli indirizzi `stable`."
  def window_start, do: div(System.system_time(:second), @window) * @window

  def verify_local_token(token) do
    Phoenix.Token.verify(A2NWeb.Endpoint, "file", token, max_age: @url_ttl)
  end

  @doc "Salva un file locale (solo adattatore locale)."
  # sobelow_skip ["Traversal.FileModule"]
  def put_local(key, source_path) do
    dest = local_path(key)
    File.mkdir_p!(Path.dirname(dest))
    File.cp!(source_path, dest)
    :ok
  end

  @doc "Salva un file piccolo generato dal server (le copertine)."
  # sobelow_skip ["Traversal.FileModule"]
  def put_binary(key, bin, content_type) do
    case adapter() do
      :s3 ->
        case ExAws.S3.put_object(bucket(), key, bin, content_type: content_type)
             |> ExAws.request() do
          {:ok, _} -> :ok
          {:error, reason} -> {:error, reason}
        end

      :local ->
        dest = local_path(key)
        File.mkdir_p!(Path.dirname(dest))
        File.write(dest, bin)
    end
  end

  def local_path(key) do
    root =
      Path.expand(
        Application.get_env(:a2n, __MODULE__, [])[:local_root] ||
          Path.join(:code.priv_dir(:a2n), "storage")
      )

    # La chiave la crea sempre il server; in più il percorso finale deve restare dentro la cartella
    path = Path.expand(Path.join(root, String.replace(key, "..", "")))

    if path == root or String.starts_with?(path, root <> "/"),
      do: path,
      else: raise(ArgumentError, "percorso fuori dalla cartella dei file")
  end

  @doc "Legge un file piccolo (i backup)."
  # sobelow_skip ["Traversal.FileModule"]
  def get_binary(key) do
    case adapter() do
      :s3 ->
        case ExAws.S3.get_object(bucket(), key) |> ExAws.request() do
          {:ok, %{body: body}} -> {:ok, body}
          {:error, reason} -> {:error, reason}
        end

      :local ->
        File.read(local_path(key))
    end
  end

  @doc "I byte da `from` a `to` compresi (richiesta Range): per leggere l'inizio di un file grande."
  # sobelow_skip ["Traversal.FileModule"]
  def read_range(key, from, to) do
    case adapter() do
      :s3 ->
        case ExAws.S3.get_object(bucket(), key, range: "bytes=#{from}-#{to}")
             |> ExAws.request() do
          {:ok, %{body: body}} -> {:ok, body}
          {:error, reason} -> {:error, reason}
        end

      :local ->
        with {:ok, io} <- File.open(local_path(key), [:read, :binary]) do
          try do
            case :file.pread(io, from, to - from + 1) do
              {:ok, bin} -> {:ok, bin}
              :eof -> {:ok, ""}
              {:error, reason} -> {:error, reason}
            end
          after
            File.close(io)
          end
        end
    end
  end

  @copy_chunk 5 * 1024 * 1024

  @doc """
  Copia il file `src` da `offset` in poi nella chiave nuova `dest`, a pezzi da 5 MB (mai tutto in memoria).
  Serve alla copia per l'ascolto senza il tag ID3 in testa (`A2N.Workers.StreamCopy`).
  """
  # sobelow_skip ["Traversal.FileModule"]
  def copy_from(src, offset, size, dest, content_type) do
    case adapter() do
      :s3 ->
        offset
        |> Stream.iterate(&(&1 + @copy_chunk))
        |> Stream.take_while(&(&1 < size))
        |> Stream.map(fn from ->
          {:ok, bin} = read_range(src, from, min(from + @copy_chunk, size) - 1)
          bin
        end)
        |> ExAws.S3.upload(bucket(), dest,
          content_type: content_type,
          max_concurrency: 2,
          timeout: 120_000
        )
        |> ExAws.request()
        |> case do
          {:ok, _} -> :ok
          {:error, reason} -> {:error, reason}
        end

      :local ->
        File.mkdir_p!(Path.dirname(local_path(dest)))

        File.open(local_path(src), [:read, :binary], fn io ->
          {:ok, _} = :file.position(io, offset)

          io
          |> IO.binstream(@copy_chunk)
          |> Stream.into(File.stream!(local_path(dest)))
          |> Stream.run()
        end)
        |> case do
          {:ok, :ok} -> :ok
          {:error, reason} -> {:error, reason}
        end
    end
  end

  @doc """
  Il file a pezzi (2 MB alla volta, in ordine), senza caricarlo tutto in memoria: serve al ZIP
  delle crate. Dal bucket arrivano 4 pezzi in parallelo.
  """
  # sobelow_skip ["Traversal.FileModule"]
  def stream(key) do
    case adapter() do
      :s3 ->
        bucket()
        |> ExAws.S3.download_file(key, :memory,
          chunk_size: 2 * 1024 * 1024,
          max_concurrency: 4,
          timeout: 120_000
        )
        |> ExAws.stream!()

      :local ->
        File.stream!(local_path(key), 2 * 1024 * 1024)
    end
  end

  @doc "File nel bucket sotto un prefisso, con dimensione e data dell'ultima modifica (in locale: nessuno)."
  def objects(prefix) do
    case adapter() do
      :s3 ->
        bucket()
        |> ExAws.S3.list_objects_v2(prefix: prefix)
        |> ExAws.stream!()
        |> Enum.map(fn o ->
          at =
            case DateTime.from_iso8601(to_string(o.last_modified)) do
              {:ok, dt, _} -> dt
              _ -> nil
            end

          %{key: o.key, size: to_int(o.size), last_modified: at}
        end)

      :local ->
        []
    end
  end

  @doc "Byte occupati da tutti i file (bucket o cartella locale)."
  # sobelow_skip ["Traversal.FileModule"]
  def total_bytes do
    case adapter() do
      :s3 ->
        bucket()
        |> ExAws.S3.list_objects_v2()
        |> ExAws.stream!()
        |> Enum.reduce(0, fn o, acc -> acc + to_int(o.size) end)

      :local ->
        root = Path.dirname(local_path("x"))

        Path.join(root, "**")
        |> Path.wildcard()
        |> Enum.reduce(0, fn p, acc ->
          case File.stat(p) do
            {:ok, %{type: :regular, size: s}} -> acc + s
            _ -> acc
          end
        end)
    end
  end

  defp to_int(n) when is_integer(n), do: n
  defp to_int(s) when is_binary(s), do: String.to_integer(s)
  defp to_int(_), do: 0

  @doc "Chiavi dei file sotto un prefisso, in ordine alfabetico (i backup hanno la data nel nome)."
  def list(prefix) do
    case adapter() do
      :s3 ->
        bucket()
        |> ExAws.S3.list_objects_v2(prefix: prefix)
        |> ExAws.stream!()
        |> Enum.map(& &1.key)
        |> Enum.sort()

      :local ->
        dir = local_path(prefix)

        case File.ls(dir) do
          {:ok, names} -> names |> Enum.map(&(prefix <> &1)) |> Enum.sort()
          _ -> []
        end
    end
  end

  @doc "Cancella un file (al termine dei 7 giorni di cestino)."
  def delete(nil), do: :ok

  # sobelow_skip ["Traversal.FileModule"]
  def delete(key) do
    case adapter() do
      :s3 ->
        case ExAws.S3.delete_object(bucket(), key) |> ExAws.request() do
          {:ok, _} -> :ok
          {:error, reason} -> {:error, reason}
        end

      :local ->
        File.rm(local_path(key))
        :ok
    end
    |> tap(fn res -> if res == :ok, do: A2N.Storage.FileCache.drop(key) end)
  end

  @doc "Chiave da ascoltare: la copia senza tag ID3 pesante se c'è, altrimenti il file caricato."
  def play_key(%{stream_key: key}) when is_binary(key) and key != "", do: key
  def play_key(%{file_key: key}), do: key

  def content_disposition(filename) do
    ascii =
      filename
      |> String.normalize(:nfd)
      |> String.replace(~r/[^\x20-\x7E]/u, "")
      |> String.replace(~s("), "'")

    ~s(attachment; filename="#{ascii}"; filename*=UTF-8''#{URI.encode(filename, &URI.char_unreserved?/1)})
  end

  @doc "Nome con cui si scarica un brano: \"Artista - Titolo.mp3\"."
  def download_name(track) do
    ext =
      Path.extname(track.file_name || "")
      |> case do
        "" -> ".mp3"
        e -> String.downcase(e)
      end

    base =
      [track.artist, track.title]
      |> Enum.reject(&(&1 in [nil, ""]))
      |> Enum.join(" - ")
      |> String.replace(~r{[/\\:*?"<>|]}, "")

    base <> ext
  end
end
