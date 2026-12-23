type StorageUploadFetchInit = {
  method: 'POST'
  headers: { 'Content-Type': string }
  body: { uri: string; type: string; name: string }
}

type StorageUploadFetchResponse = {
  ok: boolean
  json: () => Promise<unknown>
}

function toFetchRequestInit(init: StorageUploadFetchInit): RequestInit {
  return {
    method: init.method,
    headers: init.headers,
    body: init.body as unknown as BodyInit,
  }
}

export async function reactNativeStorageUploadFetch(
  url: string,
  init: StorageUploadFetchInit,
): Promise<StorageUploadFetchResponse> {
  const response = await fetch(url, toFetchRequestInit(init))
  return {
    ok: response.ok,
    json: async () => (await response.json()) as unknown,
  }
}
