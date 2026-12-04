# 测试执行沙箱镜像（G22）：最小运行时、非 root、无网络工具
FROM node:24-alpine

# 只保留运行 node --test 需要的组件，移除包管理器缓存
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /var/cache/apk/* || true

# 非特权用户（与运行时 --user 65534:65534 对应）
USER 65534:65534
WORKDIR /tmp

ENTRYPOINT ["node"]
