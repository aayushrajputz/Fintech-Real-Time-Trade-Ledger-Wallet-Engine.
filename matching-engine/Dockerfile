FROM golang:alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o matcher main.go

FROM alpine:3.19
WORKDIR /app
COPY --from=builder /app/matcher .
CMD ["./matcher"]
