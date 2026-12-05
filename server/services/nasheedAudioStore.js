// Where the nasheed recordings live (owner, 2026-12-03): private files in the
// association's Google Drive, in one folder (NASHEED_AUDIO_FOLDER). Nobody
// reaches them in Drive; the server streams them, by byte range.
function createAudioStore({ drive, folder }) {
  return {
    async ready() {
      try {
        return Boolean((await drive.getStatus())?.connected);
      } catch {
        return false;
      }
    },
    // A buffer, or a stream (body) for a recording of any size (owner, 2026-12-05).
    async upload({ buffer, body, name, mimeType }) {
      const { id } = await drive.uploadPrivateFile({ buffer, body, name, mimeType, folderPath: folder });
      return { fileId: id };
    },
    async remove(fileId) {
      await drive.deleteByIdIfExists(fileId);
    },
    async stream(fileId, range) {
      return drive.downloadStream(fileId, range);
    },
  };
}

let shared = null;
const nasheedAudioStore = () => {
  if (!shared) {
    shared = createAudioStore({
      drive: require("./googleDrive.service"),
      folder: process.env.NASHEED_AUDIO_FOLDER || "Tamheed-Anasheed/audio",
    });
  }
  return shared;
};

module.exports = { createAudioStore, nasheedAudioStore };
