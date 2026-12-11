import type {Certificate as AppleCertificate} from '@expo/apple-utils'
import type {RequestContext} from '@expo/apple-utils'
import forge from 'node-forge'

import {Certificate, CertificateType} from '@cli/apple/expo.js'

function decodeCertificate(certificateContent: string) {
  const decodedContent = forge.util.decode64(certificateContent)
  const asn1 = forge.asn1.fromDer(decodedContent)
  return forge.pki.certificateFromAsn1(asn1)
}

function encodePkcs12(pkcs12Asn1: forge.asn1.Asn1) {
  const derBytes = forge.asn1.toDer(pkcs12Asn1).getBytes()
  return forge.util.encode64(derBytes)
}

export interface CreateCertificateResult {
  certificate: AppleCertificate
  privateKey: forge.pki.rsa.PrivateKey
  privateKeyPem: string
}

// Create a new certificate
export async function createCertificate(
  ctx: RequestContext,
  certificateType = CertificateType.IOS_DISTRIBUTION,
): Promise<CreateCertificateResult> {
  const {
    keyPair: {privateKey},
    pem: csrPem,
  } = await Certificate.createCertificateSigningRequestAsync()

  const certificate = await Certificate.createAsync(ctx, {
    certificateType,
    csrContent: csrPem,
  })

  return {
    certificate,
    privateKey,
    privateKeyPem: forge.pki.privateKeyToPem(privateKey),
  }
}

export interface ExportCertificateResult {
  certificateBase64: string
  certificatePassword: string
}

// Convert to a PKCS12 file and password
export function exportCertificate(certificate: AppleCertificate, privateKey: forge.pki.rsa.PrivateKey): ExportCertificateResult {
  const decodedCertificate = decodeCertificate(certificate.attributes.certificateContent)

  const password = forge.util.encode64(forge.random.getBytesSync(16))
  const pkcs12Asn1 = forge.pkcs12.toPkcs12Asn1(privateKey, [decodedCertificate], password, {
    algorithm: '3des',
    friendlyName: 'key',
  })
  const encodedPkcs12 = encodePkcs12(pkcs12Asn1)
  return {
    certificateBase64: encodedPkcs12,
    certificatePassword: password,
  }
}
