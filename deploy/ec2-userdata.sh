#!/bin/bash
# EC2 User Data Script - runs on instance launch
# Use this as the User Data when launching an EC2 instance
# Instance type recommended: t3.medium or higher (needs 4GB+ RAM for headless Chrome)

set -e

echo "=== Course Automation EC2 Setup ==="

# Update system
apt-get update -y
apt-get install -y curl git unzip

# Install Docker
curl -fsSL https://get.docker.com | sh
systemctl enable docker
systemctl start docker

# Install Docker Compose
curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
chmod +x /usr/local/bin/docker-compose

# Clone or copy project (update this URL to your repo)
cd /opt
git clone https://github.com/YOUR_USERNAME/course-automation.git app || true
cd /opt/app

# Create .env from instance tags or SSM parameters
# Option 1: Copy .env.example and fill in values
cp .env.example .env

# Option 2: Pull from AWS SSM Parameter Store (recommended for production)
# aws ssm get-parameter --name "/course-automation/env" --with-decryption --query "Parameter.Value" --output text > .env

echo "=== Setup complete. To run: ==="
echo "cd /opt/app && docker-compose up -d"
