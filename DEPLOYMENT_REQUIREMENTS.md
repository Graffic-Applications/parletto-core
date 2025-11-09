# Deployment Requirements

This document outlines the minimum requirements and recommendations for deploying Parletto Core.

## Server Specifications

### Minimum Requirements

- **CPU**: 1 core
- **RAM**: 1 GB
- **Storage**: 10 GB (SSD recommended)
- **Network**: 1 Mbps upload/download
- **Operating System**: Linux (Ubuntu 20.04+ recommended)

**Suitable for**: Small teams (< 50 users), low traffic

### Recommended Requirements

- **CPU**: 2-4 cores
- **RAM**: 2-4 GB
- **Storage**: 20-50 GB SSD
- **Network**: 10+ Mbps upload/download
- **Operating System**: Linux (Ubuntu 22.04 LTS recommended)

**Suitable for**: Medium teams (50-500 users), moderate traffic

### High-Performance Requirements

- **CPU**: 4+ cores
- **RAM**: 8+ GB
- **Storage**: 100+ GB SSD
- **Network**: 100+ Mbps
- **Operating System**: Linux (Ubuntu 22.04 LTS or newer)

**Suitable for**: Large teams (500+ users), high traffic

## Required Services

### Database

**Default**: SQLite3

- **Storage**: Included in application storage volume
- **Backup**: Manual file copy or automated script
- **Scaling**: Single server only
- **Cost**: Free

**Alternative**: PostgreSQL or MySQL (for high-traffic applications)

- **Storage**: Separate database server or container
- **Backup**: Automated via database tools
- **Scaling**: Supports multiple application servers
- **Cost**: Varies (managed services: $15-100+/month)

### Action Cable (Real-time Messaging)

**Option 1**: Redis (Recommended for production)

- **Memory**: 100-500 MB typical usage
- **Storage**: Minimal (in-memory)
- **Scaling**: Required for multi-server deployments
- **Cost**: Free (self-hosted) or $10-50/month (managed)

**Option 2**: Solid Cable (SQLite-based)

- **Storage**: Included in SQLite database
- **Scaling**: Single server only
- **Cost**: Free
- **Note**: Use only for single-server deployments

**Development**: Async adapter (no external service needed)

## Optional Services

### File Storage

**Option 1**: Local Storage (Default)

- **Storage**: Server disk space
- **Backup**: Manual or automated file backup
- **Scaling**: Limited by server storage
- **Cost**: Free (uses server storage)

**Option 2**: Cloudflare R2

- **Storage**: Unlimited (with pricing)
- **Backup**: Handled by Cloudflare
- **Scaling**: Unlimited
- **Cost**: $0.015/GB storage, $0.01/10k Class A operations
- **Free Tier**: 10 GB storage, 1 million Class A operations/month

**Option 3**: AWS S3 / Google Cloud Storage

- **Storage**: Unlimited
- **Backup**: Handled by provider
- **Scaling**: Unlimited
- **Cost**: Similar to R2

### Email Service

**Option 1**: SMTP (Gmail, SendGrid, Mailgun, etc.)

- **Cost**: Free (Gmail) or $10-50/month (SendGrid/Mailgun)
- **Required for**: Organization invitations
- **Optional**: App works without email (invitations disabled)

**Option 2**: No Email Configuration

- **Cost**: Free
- **Note**: Email features disabled, app functions normally

## Deployment Platform Costs

### Self-Hosted VPS

**Providers**: DigitalOcean, Linode, Vultr, Hetzner

- **Minimum**: $5-10/month (1GB RAM, 1 CPU)
- **Recommended**: $12-24/month (2-4GB RAM, 2-4 CPU)
- **High-Performance**: $40-80/month (8GB+ RAM, 4+ CPU)

**Includes**: Server, storage, bandwidth
**Doesn't Include**: Managed services (Redis, database, email)

### Platform-as-a-Service

**Heroku**:

- **Hobby**: $7/month (dyno) + $15/month (PostgreSQL) + $15/month (Redis)
- **Total**: ~$37/month minimum
- **Scaling**: Additional dynos at $7/month each

**Railway**:

- **Pay-as-you-go**: ~$5-20/month (based on usage)
- **Includes**: Database, Redis addons available

**Render**:

- **Free Tier**: Limited (spins down after inactivity)
- **Paid**: $7/month (web service) + $7/month (PostgreSQL) + $7/month (Redis)
- **Total**: ~$21/month minimum

**Fly.io**:

- **Pay-as-you-go**: ~$5-15/month (based on usage)
- **Includes**: Database, Redis addons available

### Docker/Kamal Deployment

**Cost**: Server cost only (see Self-Hosted VPS above)
**Additional Services**:

- **Redis**: Self-hosted (included) or managed ($10-50/month)
- **Storage**: Included in server or separate storage service
- **Domain**: $10-15/year
- **SSL**: Free (Let's Encrypt via Kamal)

## Total Cost Estimates

### Minimum Setup (Self-Hosted)

- **VPS**: $5-10/month
- **Domain**: $1/month (annual cost)
- **Total**: ~$6-11/month

### Recommended Setup (Self-Hosted)

- **VPS**: $12-24/month
- **Domain**: $1/month
- **Managed Redis** (optional): $10/month
- **Cloudflare R2** (optional): $0-5/month
- **Total**: ~$23-40/month

### Platform-as-a-Service

- **Heroku**: ~$37/month minimum
- **Railway**: ~$10-20/month
- **Render**: ~$21/month minimum
- **Fly.io**: ~$10-20/month

## Bandwidth Considerations

### Typical Usage

- **Per User**: ~1-5 MB/month (messages, files)
- **100 Users**: ~100-500 MB/month
- **1000 Users**: ~1-5 GB/month

### File Storage

- **Organization Icons**: ~100-500 KB each
- **User Photos**: ~200 KB - 2 MB each
- **Message Attachments**: Varies (typically 1-10 MB each)

**Recommendation**: Plan for 10-50 GB storage minimum for moderate usage

## Backup Requirements

### Database

- **SQLite**: Daily file backups recommended
- **PostgreSQL/MySQL**: Automated daily backups recommended
- **Storage**: Cloud backup (S3, R2, etc.) or external storage

### File Storage

- **Local Storage**: Daily backups to external location
- **Cloud Storage**: Usually handled by provider (verify)

### Recommended Backup Strategy

1. **Daily**: Database and file storage backups
2. **Weekly**: Full system backup
3. **Retention**: Keep 7 daily, 4 weekly, 12 monthly backups

## Performance Considerations

### SQLite Limitations

- **Concurrent Writes**: Limited (single-writer)
- **File Size**: Recommended max 100-500 GB
- **Best For**: Single-server deployments, < 100 concurrent users

### When to Upgrade

**Consider PostgreSQL/MySQL if**:

- More than 100 concurrent users
- Multiple application servers needed
- High write volume (> 1000 writes/second)
- Need replication or high availability

**Consider Redis if**:

- Multiple application servers
- High real-time messaging volume
- Need pub/sub across servers

## Security Requirements

### Required

- **HTTPS/SSL**: Required for production (free via Let's Encrypt)
- **Firewall**: Restrict SSH and database ports
- **Updates**: Regular OS and dependency updates
- **Secrets Management**: Secure storage of credentials

### Recommended

- **DDoS Protection**: Cloudflare or similar
- **Monitoring**: Application and server monitoring
- **Logging**: Centralized logging solution
- **Backups**: Automated, tested backups

## Scaling Guidelines

### Vertical Scaling (Single Server)

- **Add CPU cores**: Better for concurrent requests
- **Add RAM**: Better for caching and background jobs
- **Add Storage**: For file storage and database

**Limits**: Single server can handle 100-500 concurrent users (SQLite)

### Horizontal Scaling (Multiple Servers)

**Requires**:

- PostgreSQL/MySQL (shared database)
- Redis (shared Action Cable)
- Load balancer
- Shared file storage (S3, R2, NFS)

**Cost**: 2-3x single server cost
**Capacity**: Can handle 1000+ concurrent users

## Summary

### Minimum Viable Deployment

- **Server**: $5-10/month VPS
- **Services**: SQLite (included), Solid Cable (included)
- **Total**: ~$6-11/month
- **Capacity**: 10-50 users

### Production-Ready Deployment

- **Server**: $12-24/month VPS
- **Services**: Redis ($10/month managed or self-hosted), R2 ($0-5/month)
- **Total**: ~$22-39/month
- **Capacity**: 50-500 users

### Enterprise Deployment

- **Servers**: Multiple servers ($40-200/month)
- **Services**: Managed database, Redis, CDN
- **Total**: $100-500+/month
- **Capacity**: 500+ users

For more deployment details, see [DEPLOYMENT.md](DEPLOYMENT.md).
