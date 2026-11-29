# Image Encrypter v1.0.

Use steganography to encrypt and hide your files inside seemingly benign images.  
Optionally uses AES-256 encryption and functions in any web browser both locally/offline or directly through the website.

![Webpage UI](screenshot.png)

## Usage

- Open index.html in a web browser or serve this folder over HTTPS. Keep css/, js/, img/, and InlineSource/ in the root directory with index.html. 

You have two options:

- Download the new image with your hidden/encrypted image inside and use the website to extract the hidden image.

- Download the full .zip archive folder which downloads your encoded/encrypted hidden-file.png with a self-contained index.html.

- Extract the zip and open index.html for offline use, this way you can encrypt or decrypt your own files offline whenever you choose. 

To recover a file, choose Extract/Decrypt, select the PNG, and enter your passkey (if encryption was used). 
Don't edit the newly generated .png file after binding an image inside it.

## Additional info

* The full website source is stored online at https://github.com/x87e/image-encrypter.

* If you edit the website source, run python build.py to regenerate InlineSource/index.html. 

* The bundled page uses your system font, the web version uses Space Mono. 

* Licenses are in the licenses folder.
