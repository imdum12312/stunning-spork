self.__uv$config = {
    prefix: "/api/v1/uv/service/",
    encodeUrl: Ultraviolet.codec.xor.encode,
    decodeUrl: Ultraviolet.codec.xor.decode,
    handler: "/api/v1/uv/uv.handler.js",
    client: "/api/v1/uv/uv.client.js",
    bundle: "/api/v1/uv/uv.bundle.js",
    config: "/api/v1/uv/uv.config.js",
    sw: "/api/v1/uv/uv.sw.js",
};
