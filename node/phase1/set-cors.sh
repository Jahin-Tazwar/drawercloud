#!/data/data/com.termux/files/usr/bin/bash
# Apply the bucket CORS rule (needed by the Ente desktop/web apps, which upload from a browser engine).
set -e
. ~/.config/personal-cloud/s3.env
f=$PREFIX/tmp/cors.xml
cat > $f <<'EOF'
<CORSConfiguration><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedMethod>POST</AllowedMethod><AllowedMethod>DELETE</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3000</MaxAgeSeconds></CORSRule></CORSConfiguration>
EOF
md5=$(openssl dgst -md5 -binary $f | base64)
sha=$(sha256sum $f | cut -c1-64)
code=$(curl -s -o $PREFIX/tmp/cors.out -w "%{http_code}" --aws-sigv4 "aws:amz:us-east-1:s3" --user "$S3_KEY:$S3_SECRET" \
  -H "Content-MD5: $md5" -H "x-amz-content-sha256: $sha" -X PUT --data-binary @$f "http://127.0.0.1:3200/b2-eu-cen?cors")
echo "put CORS: $code $(grep -o '<Code>[^<]*' $PREFIX/tmp/cors.out)"
rm -f $f $PREFIX/tmp/cors.out
