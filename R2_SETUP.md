# Cloudflare R2 Setup Guide (Optional)

**Note**: This setup is **optional**. The application will automatically fall back to local file storage if R2 is not configured.

This guide explains how to configure Cloudflare R2 for storing organization icons and user photos. R2 is an S3-compatible object storage service that provides scalable file storage.

## Prerequisites

1. A Cloudflare account with R2 enabled
2. An R2 bucket created
3. R2 API credentials (Access Key ID and Secret Access Key)

## Configuration Steps

### 1. Create an R2 Bucket

1. Log in to your Cloudflare dashboard
2. Navigate to R2 Object Storage
3. Create a new bucket (e.g., `rails-chat-app-icons`)
4. Note the bucket name for later

### 2. Generate R2 API Credentials

1. In the Cloudflare dashboard, go to R2 > Manage R2 API Tokens
2. Create API Token
3. Select "Object Read & Write" permissions
4. Save the **Access Key ID** and **Secret Access Key** securely

### 3. Get Your R2 Endpoint URL

Your R2 endpoint URL will be in the format:

```
https://<account-id>.r2.cloudflarestorage.com
```

You can find your account ID in the R2 dashboard or your Cloudflare account settings.

### 4. Configure Rails Credentials

Add your R2 credentials to Rails encrypted credentials:

```bash
bin/rails credentials:edit
```

**Tip**: See `config/credentials.example.yml` for a template showing the structure.

Save and close the editor. Rails will encrypt these credentials automatically.

### 5. Configure Active Storage

The application is configured to use R2 in production and development (if credentials are present). You can verify the configuration in:

- `config/storage.yml` - Contains the R2 storage configuration
- `config/environments/development.rb` - Uses R2 if credentials exist, otherwise falls back to local storage
- `config/environments/production.rb` - Uses R2 by default

### 6. Test the Setup

1. Start your Rails server: `bin/dev`
2. Log in to your application
3. Navigate to Organization Settings
4. Try uploading an organization icon
5. Check that the icon appears in the organization sidebar

## Security Notes

- **Never commit your credentials** to version control
- Rails credentials are encrypted and can be safely committed
- Presigned URLs are generated server-side for security
- Only organization owners can upload icons
- Icons are stored with organization-specific keys for isolation

## Troubleshooting

### Icons don't appear after upload

1. Check that R2 credentials are correctly set in Rails credentials
2. Verify the bucket name matches exactly
3. Check the Rails logs for any S3/R2 errors
4. Ensure your R2 API token has the correct permissions

### "Failed to generate presigned URL" error

1. Verify R2 credentials are present and correct
2. Check that `aws-sdk-s3` gem is installed: `bundle install`
3. Ensure the R2 endpoint URL is correct
4. Check that your R2 bucket exists and is accessible

### Development vs Production

- **Development**: Will use R2 if credentials are set, otherwise falls back to local storage
- **Production**: Uses R2 if credentials are set, otherwise falls back to local storage in `/rails/storage/`

**Important**: Without R2, files are stored locally on the server. Ensure you have adequate disk space and backup your storage directory regularly.

## How It Works

1. User selects an image file in Organization Settings
2. Frontend requests a presigned PUT URL from the server
3. Frontend uploads directly to R2 using the presigned URL
4. Frontend notifies the server that upload is complete
5. Server creates an Active Storage blob record and attaches it to the organization
6. Presigned GET URLs are generated server-side when icons are displayed
7. Icons appear in the organization sidebar automatically

All GET and PUT requests to R2 are handled through presigned URLs generated on the server for security.
