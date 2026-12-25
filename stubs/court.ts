import { XMLParser } from 'fast-xml-parser';
import type { FastifyInstance } from 'fastify';
import { facts, latency, two } from './data.ts';

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });

const envelope = (body: string) => `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;

/** A SOAP 1.1 service of the older kind: US dates, thousands separators, everything is text. */
export async function court(app: FastifyInstance) {
  app.addContentTypeParser('text/xml', { parseAs: 'string' }, (_req, body, done) => done(null, body));
  app.post<{ Body: string }>('/CourtRecords.asmx', async (req, reply) => {
    await latency();
    reply.type('text/xml; charset=utf-8');
    const parcel = parser.parse(req.body)?.Envelope?.Body?.SearchJudgments?.ParcelNumber;
    if (!parcel) {
      reply.code(500);
      return envelope(
        '<soap:Fault><faultcode>soap:Client</faultcode><faultstring>ParcelNumber</faultstring></soap:Fault>',
      );
    }
    const f = facts(parcel);
    const amount = f.broken ? 'see clerk' : `${1 + (f.seed % 40)},250.00`;
    const filed = f.broken ? 'unknown' : `${two(f.month)}/${two(f.day)}/${f.year + 1}`;
    const judgment = `<Judgment><CaseNumber>CV-${f.seed % 100000}</CaseNumber><Debtor>${f.seller}</Debtor><Amount>${amount}</Amount><FiledOn>${filed}</FiledOn></Judgment>`;
    return envelope(
      `<SearchJudgmentsResponse xmlns="urn:court"><Result>${judgment}</Result></SearchJudgmentsResponse>`,
    );
  });
}
