
To create the service:

> sudo cp pimotion.service /lib/systemd/system/
> sudo chmod 644 /lib/systemd/system/pimotion.service
> sudo systemctl daemon-reload
> sudo systemctl enable pimotion.service


To create the cron job:

> crontab -e
0 * * * * /home/pi/cleanup.sh


Enable PWM on pins by adding this line to the end of /boot/config.txt:
dtoverlay=pwm-2chan,pin=12,func=4,pin2=13,func2=4