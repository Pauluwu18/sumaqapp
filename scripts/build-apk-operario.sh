#!/usr/bin/env bash
# Uso: scripts/build-apk-operario.sh <versionCode> <versionName> ["notas de la versión"]
# Genera el APK del operario, lo copia a public/operario/ y actualiza version.json.
# Después: commit + push -> los celulares ven el aviso "Nueva versión" y la descargan.
set -e
cd "$(dirname "$0")/.."
VC="${1:?falta versionCode (número entero, siempre mayor que el anterior)}"
VN="${2:?falta versionName, ej. 1.1}"
NOTAS="${3:-}"
export JAVA_HOME="${JAVA_HOME:-C:\\Program Files\\Android\\Android Studio\\jbr}"

sed -i "s/versionCode [0-9]*/versionCode $VC/; s/versionName \"[^\"]*\"/versionName \"$VN\"/" android-operario/app/build.gradle
sed -i "s#SumaqOperarioApk/[0-9]*#SumaqOperarioApk/$VC#" android-operario/app/src/main/assets/capacitor.config.json capacitor.operario.config.ts

( cd android-operario && ./gradlew.bat assembleDebug )
cp android-operario/app/build/outputs/apk/debug/app-debug.apk public/operario/SUMAQ-Operario.apk
cat > public/operario/version.json <<EOF
{
  "versionCode": $VC,
  "versionName": "$VN",
  "apk": "https://raw.githubusercontent.com/Pauluwu18/sumaqapp/main/public/operario/SUMAQ-Operario.apk",
  "notas": "$NOTAS"
}
EOF
echo "Listo: public/operario/SUMAQ-Operario.apk (v$VN, código $VC)"
