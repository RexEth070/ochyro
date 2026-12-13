package rpc

import (
	"testing"
)

func TestUnwrapGnoStringResult(t *testing.T) {
	raw := `("{\"allowed\":true,\"code\":\"OK\"}" string)`
	got, err := unwrapGnoStringResult(raw)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := `{"allowed":true,"code":"OK"}`
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestDefaultClientConfig(t *testing.T) {
	c := NewClient("", "", "")
	if c.RPCURL != DefaultRPCURL {
		t.Fatalf("expected default RPCURL %q, got %q", DefaultRPCURL, c.RPCURL)
	}
	if c.ChainID != DefaultChainID {
		t.Fatalf("expected default ChainID %q, got %q", DefaultChainID, c.ChainID)
	}
	if c.RealmPath != DefaultTradeRealmPath {
		t.Fatalf("expected default RealmPath %q, got %q", DefaultTradeRealmPath, c.RealmPath)
	}
}
