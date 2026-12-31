# Show the RS Leaderboards overlay in OBS Studio

On one PC, sign in to RS Leaderboards and choose **OBS Overlay → Copy URL**. Add a **Browser** source in OBS, uncheck **Local file** and paste the address into **URL**. Use the new file URL even if you previously used the direct HTTP address. The local page waits for the app and reconnects automatically.

## Using a second PC

1. In **Config → Addons**, enable overlay sharing. Set the host to your gaming PC's local network IP address. Only enable this on a trusted network because anyone who can reach that address and port can see the overlay.
2. For the HTML overlay including custom CSS, set the Browser source URL to the gaming PC's address and port followed by `/overlay`, for example `http://192.168.1.20:9001/overlay`. Start the gaming PC app first.

## Legacy image source

The image source supports built-in styles only. Enable network sharing as above before using it.

1. Choose **Open Addons Folder** and copy this entire folder to the streaming PC.
2. In the copied `config.js`, set `addonsHost` and `addonsPort` to match the gaming PC's settings.
3. In OBS, add a **Browser** source, check **Local file** and select the copied `capture/capture.html`.

Sample data stays in the app.
