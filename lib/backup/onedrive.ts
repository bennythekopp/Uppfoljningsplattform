// Legacy imports use the current provider. Old Microsoft credentials are never read.
export {
  GoogleDrive as OneDrive,
  googleDriveConfig as oneDriveConfig,
  backupDestination,
  safeName,
  stableName,
} from './googledrive';
