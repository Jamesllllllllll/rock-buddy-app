# Show the RS Leaderboards overlay in OBS Studio

On one PC, sign in to RS Leaderboards and choose **OBS Overlay → Copy URL**. Add a **Browser** source in OBS, uncheck **Local file** and paste the address into **URL**. No addon setup is needed.

## Using a second PC

1. In **Config → Addons**, enable overlay sharing. Set the host to your gaming PC's local network IP address. Only enable this on a trusted network because anyone who can reach that address and port can see the overlay.
2. Choose **Open Addons Folder** and copy this entire folder to the streaming PC.
3. In the copied `config.js`, set `addonsHost` and `addonsPort` to match the gaming PC's settings.
4. In OBS, add a **Browser** source, check **Local file** and select the copied `capture/capture.html`.

Both sources use the appearance and columns from **OBS Overlay**. Sample data stays in the app.
