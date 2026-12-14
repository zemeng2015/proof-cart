import {z} from 'zod';
import {STOREFRONT_API_VERSION} from '../catalog/storefront-transport.server';

export const CartServiceConfig = z.strictObject({
  merchant: z.string().max(253).regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/),
  privateToken: z.string().min(1).max(2048).regex(/^[!-~]+$/),
  buyerIp: z.union([z.ipv4(), z.ipv6()]),
  country: z.enum(['US', 'CA', 'GB', 'DE', 'FR']),
  language: z.enum(['EN','DE','FR']),
  // Stable per server session, including the review before Shopify allocates a cart ID.
  sessionCartRef: z.string().regex(/^[a-f0-9]{64}$/),
  checkoutHost: z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/),
  timeoutMs: z.int().min(1).max(15000).default(5000),
});
export type Config = z.output<typeof CartServiceConfig>;

export function invalid(): never {throw new Error('Storefront cart unavailable.');}

const envelope = z.object({
  data: z.record(z.string(),z.unknown()), errors: z.array(z.unknown()).max(0).optional(),
  extensions: z.object({context:z.object({country:z.string(),language:z.string()})}),
});

export function createCartRequest(config: Config, fetcher: typeof fetch) {
  return async function request(query: string, variables: object) {
    const controller = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Storefront cart unavailable.'));
      }, config.timeoutMs);
    });
    async function run() {
      const response = await fetcher('https://' + config.merchant + '/api/' + STOREFRONT_API_VERSION + '/graphql.json', {
        method:'POST', cache:'no-store', redirect:'error', signal:controller.signal,
        headers:{'Content-Type':'application/json','Shopify-Storefront-Private-Token':config.privateToken,'Shopify-Storefront-Buyer-IP':config.buyerIp},
        body:JSON.stringify({query,variables}),
      });
      if (controller.signal.aborted || !response.ok || response.headers.get('X-Shopify-API-Version') !== STOREFRONT_API_VERSION ||
          !/^application\/(?:json|graphql-response\+json)(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '') || !response.body) {
        void response.body?.cancel().catch(() => {});
        return invalid();
      }
      reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8',{fatal:true});
      let bytes = 0;
      let text = '';
      while (!controller.signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > 2 * 1024 * 1024) return invalid();
        text += decoder.decode(chunk.value,{stream:true});
      }
      if (controller.signal.aborted) return invalid();
      const parsed = envelope.parse(JSON.parse(text + decoder.decode()));
      if (parsed.extensions.context.country !== config.country || parsed.extensions.context.language !== config.language) return invalid();
      return parsed.data;
    }
    try {return await Promise.race([run(), timeout]);}
    finally {
      clearTimeout(timer!);
      void reader?.cancel().catch(() => {});
    }
  };
}
