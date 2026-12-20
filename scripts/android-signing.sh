#!/usr/bin/env bash
# Assinatura do APK Android com a keystore fixa das releases.
#
#   scripts/android-signing.sh check                 confere os secrets, sem build
#   scripts/android-signing.sh sign ENTRADA SAIDA    alinha, assina e confere o APK
#
# Variáveis: KEYSTORE_BASE64, KEYSTORE_PASSWORD, KEY_ALIAS e KEY_PASSWORD (opcional,
# igual à da keystore quando vazia). `sign` também usa BUILD_TOOLS (pasta com zipalign
# e apksigner).
#
# Todas as versões precisam da MESMA chave: o Android só instala uma atualização
# assinada pelo mesmo certificado. Até a 0.9.7 o CI assinava com uma chave temporária
# quando os secrets faltavam, e nenhum APK instalava por cima da versão anterior.
set -euo pipefail

# SHA-256 do certificado da keystore das releases (não é segredo: qualquer APK assinado
# mostra). Também é o que os builds locais usam (~/.susuedition-keys). Para testar o
# script com outra chave, defina ANDROID_CERT_SHA256.
EXPECTED_CERT_SHA256="${ANDROID_CERT_SHA256:-f32e57a7cb2cdb687ef4f2a88cf113d4cdc0669067d6794994ef9392dbd8efd8}"

fail() {
  echo "::error::$*" >&2
  exit 1
}

require_secrets() {
  local missing=()
  [ -n "${KEYSTORE_BASE64:-}" ] || missing+=(ANDROID_KEYSTORE_BASE64)
  [ -n "${KEYSTORE_PASSWORD:-}" ] || missing+=(ANDROID_KEYSTORE_PASSWORD)
  [ -n "${KEY_ALIAS:-}" ] || missing+=(ANDROID_KEY_ALIAS)
  if [ ${#missing[@]} -gt 0 ]; then
    fail "Secrets ausentes: ${missing[*]}. Sem a keystore fixa o APK não instala por cima da versão anterior (README, \"APK signing\")."
  fi
  export KEY_PASSWORD="${KEY_PASSWORD:-$KEYSTORE_PASSWORD}"
}

decode_keystore() {
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  KS="$WORK/release.jks"
  printf '%s' "$KEYSTORE_BASE64" | tr -d '\r\n ' | base64 -d > "$KS" 2>/dev/null ||
    fail "ANDROID_KEYSTORE_BASE64 não é um base64 válido (gere com: base64 -w0 susuedition.jks)."
}

check_cert() {
  local got="$1"
  echo "Certificado (SHA-256): ${got:-?}"
  [ "$got" = "$EXPECTED_CERT_SHA256" ] ||
    fail "Certificado diferente do esperado ($EXPECTED_CERT_SHA256): um APK com outra chave não instala por cima das versões publicadas."
}

case "${1:-}" in
  check)
    require_secrets
    decode_keystore
    cert=$(keytool -exportcert -keystore "$KS" -storepass:env KEYSTORE_PASSWORD -alias "$KEY_ALIAS" 2>/dev/null |
      sha256sum | cut -d' ' -f1) ||
      fail "Não abriu a keystore: confira ANDROID_KEYSTORE_PASSWORD e ANDROID_KEY_ALIAS."
    # Usar a chave privada (pedido de certificado) confirma também a senha da chave.
    keytool -certreq -keystore "$KS" -storepass:env KEYSTORE_PASSWORD -keypass:env KEY_PASSWORD \
      -alias "$KEY_ALIAS" > /dev/null 2>&1 ||
      fail "A senha da chave não confere: confira ANDROID_KEY_PASSWORD (ou deixe vazia se for igual à da keystore)."
    check_cert "$cert"
    echo "Keystore OK: o próximo APK vai instalar por cima das versões assinadas com ela."
    ;;
  sign)
    [ $# -eq 3 ] || fail "uso: $0 sign ENTRADA.apk SAIDA.apk"
    in="$2"
    out="$3"
    bt="${BUILD_TOOLS:?defina BUILD_TOOLS}"
    require_secrets
    decode_keystore
    # -P 16: bibliotecas nativas alinhadas a 16 KB (aparelhos com páginas de 16 KB).
    "$bt/zipalign" -f -P 16 4 "$in" "$WORK/aligned.apk"
    "$bt/apksigner" sign --ks "$KS" --ks-pass env:KEYSTORE_PASSWORD --key-pass env:KEY_PASSWORD \
      --ks-key-alias "$KEY_ALIAS" --out "$out" "$WORK/aligned.apk"
    certs=$("$bt/apksigner" verify --print-certs "$out")
    [ "$(grep -c '^Signer #[0-9]* certificate SHA-256 digest' <<< "$certs")" -eq 1 ] ||
      fail "O APK deveria ter exatamente um certificado."
    check_cert "$(sed -n 's/^Signer #1 certificate SHA-256 digest: //p' <<< "$certs")"
    ;;
  *)
    fail "uso: $0 check | sign ENTRADA.apk SAIDA.apk"
    ;;
esac
