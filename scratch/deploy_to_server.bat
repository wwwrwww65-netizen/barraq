@echo off
set SSH_ASKPASS=C:\Users\lenovo\.gemini\antigravity\brain\fa914ebe-fad7-4607-b3c5-c5d2da75fa37\scratch\askpass.cmd
set SSH_ASKPASS_REQUIRE=force
set DISPLAY=1
echo [1/2] Copying files to cloud server...
scp -P 2223 -o StrictHostKeyChecking=accept-new cloud-server\server.js cloud-server\sql-database.js akram@95.217.43.157:/tmp/
if %ERRORLEVEL% NEQ 0 (
    echo SCP failed with error %ERRORLEVEL%
    exit /b %ERRORLEVEL%
)

echo [2/2] Installing files and restarting service on server...
ssh -p 2223 -o StrictHostKeyChecking=accept-new akram@95.217.43.157 "echo akram654321 | sudo -S sh -c 'cp /tmp/server.js /opt/mister-casher-cloud/ && cp /tmp/sql-database.js /opt/mister-casher-cloud/ && rm -f /tmp/server.js /tmp/sql-database.js && systemctl restart mister-casher-cloud.service && systemctl is-active mister-casher-cloud.service && curl -fsS http://127.0.0.1:8787/health'"
