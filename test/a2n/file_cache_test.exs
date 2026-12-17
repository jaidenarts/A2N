defmodule A2N.Storage.FileCacheTest do
  @moduledoc "Copia su disco delle copertine: prima dal bucket, poi dal disco, e sparisce con il file."
  use ExUnit.Case, async: false
  alias A2N.Storage
  alias A2N.Storage.FileCache

  test "la prima volta copia dal bucket, poi serve la copia anche se il bucket non ce l'ha più" do
    key = Storage.new_key("covers", "c.jpg")
    :ok = Storage.put_binary(key, "jpeg-1", "image/jpeg")

    assert {:ok, path} = FileCache.path(key)
    assert File.read!(path) == "jpeg-1"

    # sparito dal bucket: la copia resta (le chiavi non cambiano mai contenuto)
    File.rm!(Storage.local_path(key))
    assert {:ok, ^path} = FileCache.path(key)
    assert File.read!(path) == "jpeg-1"
  end

  test "chiave che non esiste: errore e nessuna copia" do
    key = Storage.new_key("covers", "manca.jpg")
    assert {:error, _} = FileCache.path(key)
    dir = Application.fetch_env!(:a2n, FileCache)[:dir]
    assert Path.wildcard(Path.join(dir, "**/*.tmp")) == []
  end

  test "drop toglie la copia" do
    key = Storage.new_key("covers", "c.jpg")
    :ok = Storage.put_binary(key, "jpeg-2", "image/jpeg")
    {:ok, path} = FileCache.path(key)
    :ok = FileCache.drop(key)
    refute File.exists?(path)
  end
end
