#!/bin/bash
set -eu
for service in user course task notification statistics note; do
  var="${service^^}_DB_PASSWORD"
  password="${!var}"
  [[ "$password" =~ ^[a-f0-9]{48}$ ]] || exit 1
  MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot <<SQL
CREATE DATABASE IF NOT EXISTS courselens_$service CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS '${service}_app'@'%' IDENTIFIED BY '$password';
GRANT ALL ON courselens_$service.* TO '${service}_app'@'%';
SQL
done
