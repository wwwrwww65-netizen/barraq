@echo off
set SSH_ASKPASS=C:\Users\lenovo\.gemini\antigravity\brain\fa914ebe-fad7-4607-b3c5-c5d2da75fa37\scratch\askpass.cmd
set SSH_ASKPASS_REQUIRE=force
set DISPLAY=1
ssh -p 2223 -o StrictHostKeyChecking=accept-new akram@95.217.43.157 "echo akram654321 | sudo -S journalctl -u mister-casher-cloud -n 25 --no-pager"
ssh -p 2223 -o StrictHostKeyChecking=accept-new akram@95.217.43.157 "curl -fsS http://127.0.0.1:8787/health"
